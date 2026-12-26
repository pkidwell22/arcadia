"""The forecast for the Weather site. Hermes runs this every hour (skills/drive-sites: sealed, from the site's folder);
it leaves data/weather.json, or ends with an error and the last forecast stays.

Open-Meteo gives the hours and days and, in the United States, the National Weather Service its own words and any warnings,
for one fixed point: the place rounded to two decimals (about 1 km). A street address is never sent anywhere.

PLACE says where: {"name": "Lisbon, Portugal", "latitude": 38.72, "longitude": -9.14, "timezone": "Europe/Lisbon",
"units": "metric"}; units is "metric" or "us". While it is None nothing is fetched, and the page asks for a place.
"""
import json
import sys
import time
import urllib.parse
import urllib.request
from datetime import datetime, timezone

PLACE = None
WHERE = PLACE or {}
LAT, LON, TZ = round(float(WHERE.get("latitude", 0)), 2), round(float(WHERE.get("longitude", 0)), 2), WHERE.get("timezone", "auto")
METRIC = WHERE.get("units") == "metric"
UA = "personal-weather-page (local, no contact)"
OPEN_METEO = "https://api.open-meteo.com/v1/forecast?" + urllib.parse.urlencode({
    "latitude": LAT, "longitude": LON, "timezone": TZ, "forecast_days": 8,
    "temperature_unit": "celsius" if METRIC else "fahrenheit", "wind_speed_unit": "kmh" if METRIC else "mph", "precipitation_unit": "mm" if METRIC else "inch",
    "current": "temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,is_day,"
               "wind_speed_10m,wind_gusts_10m,wind_direction_10m,precipitation,cloud_cover,pressure_msl",
    "hourly": "temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,"
              "precipitation_probability,is_day,wind_speed_10m,wind_direction_10m,cloud_cover,pressure_msl",
    "daily": "weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,"
             "precipitation_probability_max,precipitation_sum,uv_index_max,wind_speed_10m_max,wind_gusts_10m_max",
})


def get_json(url, accept="application/geo+json"):
    for wait in (3, None):          # twice at most: the whole run has two minutes
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": accept})
            with urllib.request.urlopen(req, timeout=12) as r:
                return json.load(r)
        except Exception as exc:  # network, HTTP, JSON
            if wait is None:
                raise RuntimeError("%s: %s" % (urllib.parse.urlsplit(url).netloc, exc))
            time.sleep(wait)


def optional(what, read):
    """The page works without what the National Weather Service adds."""
    try:
        return read()
    except Exception as exc:
        print("%s left out (%s)" % (what, exc), file=sys.stderr)
        return []


def periods():
    point = get_json("https://api.weather.gov/points/%.2f,%.2f" % (LAT, LON))
    return [{k: p.get(k) for k in ("name", "shortForecast", "detailedForecast", "isDaytime", "temperature")}
            for p in get_json(point["properties"]["forecast"])["properties"]["periods"][:4]]


def alerts():
    found = get_json("https://api.weather.gov/alerts/active?point=%.2f,%.2f" % (LAT, LON))
    return [{k: f["properties"].get(k) for k in ("event", "headline", "severity", "ends")} for f in found.get("features", [])[:4]]


def main():
    if not PLACE:
        with open("data/weather.json", "w", encoding="utf-8") as out:
            json.dump({"setup": True}, out)
        return
    om = get_json(OPEN_METEO, "application/json")
    for key in ("hourly", "daily"):
        if not om.get(key, {}).get("time"):
            raise RuntimeError("Open-Meteo returned no %s data" % key)
    data = {"fetched_at": datetime.now(timezone.utc).isoformat(timespec="seconds"), "timezone": om.get("timezone") or TZ, "place": WHERE.get("name", ""),
            "units": "metric" if METRIC else "us", "current": om.get("current", {}),
            "hourly": om["hourly"], "daily": om["daily"], "nws": {"periods": optional("NWS forecast", periods)}, "alerts": optional("NWS alerts", alerts)}
    with open("data/weather.json", "w", encoding="utf-8") as out:
        json.dump(data, out, separators=(",", ":"))


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        sys.exit("The forecast could not be fetched (%s)" % exc)
