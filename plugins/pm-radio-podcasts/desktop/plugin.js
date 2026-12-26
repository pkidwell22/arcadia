import {
  atom, Button, createBudgetedLoop, GlyphSpinner, icons, Popover, PopoverContent, PopoverTrigger, randomUuid,
  SearchField, Tip, usePluginI18n, host,
  useQuery, useValue
} from '@hermes/plugin-sdk'
import { Fragment, useEffect, useRef, useState } from 'react'
import { jsx, jsxs } from 'react/jsx-runtime'

const ID = 'pm-radio-podcasts'
// The Media page (owned by hermes-rss) renders this plugin's library views
// through a versioned same-renderer bridge. It carries the ONE mounted player;
// mounting a view never creates, stops, or starts playback.
const MEDIA_AUDIO_BRIDGE = '__hermesMediaAudioV1'
const MEDIA_AUDIO_EVENT = 'hermes:media-audio:v1'
function createMediaAudioBridge(player, ctx) {
  return {
    version: 1,
    PodcastsView() {
      // /media?tab=podcasts&view=news opens News; the shell itself reads only tab=.
      return jsx(EpisodeLibrary, { player, ctx, initialTab: mediaView() || 'episodes', hideMusic: true, embedded: true })
    },
    // The same library with its tabs drawn by the page that holds it (plugins/pm-media).
    LibraryView({ view, onView }) {
      return jsx(EpisodeLibrary, { player, ctx, hideMusic: true, embedded: true, view, onView })
    },
    MusicView() {
      return jsx(PlaylistsPage, { player })
    },
    // The Audio section of the Workspace sidebar (pm-session-details).
    NowPlaying() {
      return jsx(SidebarAudio, { player, ctx })
    }
  }
}
function installMediaAudioBridge(bridge) {
  window[MEDIA_AUDIO_BRIDGE] = bridge
  window.dispatchEvent(new CustomEvent(MEDIA_AUDIO_EVENT, { detail: { version: 1, available: true } }))
  return () => {
    if (window[MEDIA_AUDIO_BRIDGE] !== bridge) return
    delete window[MEDIA_AUDIO_BRIDGE]
    window.dispatchEvent(new CustomEvent(MEDIA_AUDIO_EVENT, { detail: { version: 1, available: false } }))
  }
}

const NIGHTRIDE = 'https://stream.nightride.fm/'
const PRESETS = [
  { id: 'chillsynth', name: 'Chillsynth', description: 'Soft focus · warm synths', provider: 'Nightride FM', url: `${NIGHTRIDE}chillsynth.mp3`, homepage: 'https://nightride.fm/?station=chillsynth' },
  { id: 'nightride', name: 'Nightride', description: 'Synthwave · after hours', provider: 'Nightride FM', url: `${NIGHTRIDE}nightride.mp3`, homepage: 'https://nightride.fm/' },
  { id: 'darksynth', name: 'Darksynth', description: 'Dark electronics · high energy', provider: 'Nightride FM', url: `${NIGHTRIDE}darksynth.mp3`, homepage: 'https://nightride.fm/?station=darksynth' },
  { id: 'spacesynth', name: 'Spacesynth', description: 'Cosmic synths · retro futures', provider: 'Nightride FM', url: `${NIGHTRIDE}spacesynth.mp3`, homepage: 'https://nightride.fm/?station=spacesynth' },
  { id: 'paradise-main', name: 'Main Mix', description: 'Eclectic · human selected', provider: 'Radio Paradise', url: 'https://stream.radioparadise.com/aac-128', homepage: 'https://radioparadise.com/' },
  { id: 'paradise-mellow', name: 'Mellow Mix', description: 'A gentler pace', provider: 'Radio Paradise', url: 'https://stream.radioparadise.com/mellow-flac', homepage: 'https://radioparadise.com/' },
  { id: 'eve-radio', name: 'EVE Radio', description: 'GamingNow · EVE community radio', provider: 'GamingNow', url: 'https://media01.gamingnow.net:8010/erweb.mp3', homepage: 'https://gamingnow.net/eve-radio/' }
]

const EN = {
  radio: 'Radio', browse: 'Choose a station', play: 'Play radio', pause: 'Pause radio', next: 'Next station',
  live: 'Live', paused: 'Paused', connecting: 'Connecting', error: 'Stream unavailable', retry: 'Try again',
  search: 'Find a station…', volume: 'Volume', audioOnly: 'Audio playing · visualizer unavailable',
  mute: 'Mute radio', unmute: 'Unmute radio', save: 'Star station', unsave: 'Unstar station',
  visit: 'Visit station website', artistProfile: 'Visit artist profile',
  noResults: 'No stations found', searchHint: 'Search by station name. Try jazz, ambient, or house.',
  searchError: 'Station search is unavailable. Your presets still work.', searching: 'Searching stations',
  directory: 'Search powered by Radio Browser', note: 'Live radio · next switches stations',
  streamError: 'This stream could not connect. Try again or choose another station.',
  close: 'Close radio', nowPlaying: 'Now playing', elsewhere: 'Paused — playing in another window',
  pinned: 'Starred', stations: 'Stations', shows: 'Shows', playing: 'Playing', liveRadio: 'Live radio', searchScope: 'Searches your stations, then Radio Browser',
  'chillsynthDescription': 'Soft focus · warm synths', 'nightrideDescription': 'Synthwave · after hours',
  'darksynthDescription': 'Dark electronics · high energy', 'spacesynthDescription': 'Cosmic synths · retro futures',
  'paradise-mainDescription': 'Eclectic · human selected', 'paradise-mellowDescription': 'A gentler pace'
}
const LOCALES = {
  en: EN,
  ja: { ...EN, artistProfile: 'アーティストのプロフィールを開く', audioOnly: '再生中 · 波形を表示できません', radio: 'ラジオ', browse: 'ステーションを選択', play: 'ラジオを再生', pause: 'ラジオを一時停止', next: '次のステーション', live: 'ライブ', paused: '一時停止', connecting: '接続中', error: '再生できません', retry: '再試行', search: 'ステーションを検索…', volume: '音量', mute: 'ミュート', unmute: 'ミュート解除', save: 'ステーションにスターを付ける', unsave: 'スターを外す', pinned: 'スター付き', stations: 'ステーション', visit: '公式サイトを開く', noResults: '見つかりませんでした', searchHint: '名前で検索。jazz、ambient、house など。', searchError: '検索できません。おすすめは再生できます。', searching: '検索中', directory: 'Radio Browser による検索', note: 'ライブ放送 · 次へでステーションを切り替え', streamError: '接続できませんでした。再試行するか別のステーションを選んでください。', close: 'ラジオを閉じる', nowPlaying: '再生中', elsewhere: '別のウィンドウで再生中', 'chillsynthDescription': 'やさしい集中 · 暖かなシンセ', 'nightrideDescription': 'シンセウェーブ · 深夜', 'darksynthDescription': 'ダークな電子音 · 高揚感', 'spacesynthDescription': '宇宙的シンセ · レトロな未来', 'paradise-mainDescription': '多彩な選曲 · 人がキュレーション', 'paradise-mellowDescription': 'ゆったりした時間' },
  zh: { ...EN, artistProfile: '访问艺人主页', audioOnly: '正在播放 · 无法显示波形', radio: '电台', browse: '选择电台', play: '播放电台', pause: '暂停电台', next: '下一个电台', live: '直播', paused: '已暂停', connecting: '正在连接', error: '无法播放', retry: '重试', search: '搜索电台…', volume: '音量', mute: '静音', unmute: '取消静音', save: '为电台加星标', unsave: '取消星标', pinned: '已加星标', stations: '电台', visit: '访问电台网站', noResults: '没有找到电台', searchHint: '按名称搜索，例如 jazz、ambient 或 house。', searchError: '暂时无法搜索，精选电台仍可使用。', searching: '正在搜索', directory: '搜索由 Radio Browser 提供', note: '直播电台 · 下一首将切换电台', streamError: '无法连接，请重试或选择其他电台。', close: '关闭电台', nowPlaying: '正在播放', elsewhere: '已暂停，正在其他窗口播放', 'chillsynthDescription': '轻松专注 · 温暖合成器', 'nightrideDescription': '合成器浪潮 · 深夜', 'darksynthDescription': '暗黑电子 · 充满能量', 'spacesynthDescription': '宇宙合成器 · 复古未来', 'paradise-mainDescription': '多元风格 · 人工精选', 'paradise-mellowDescription': '放慢节奏' },
  'zh-hant': { ...EN, artistProfile: '造訪藝人主頁', audioOnly: '播放中 · 無法顯示波形', radio: '電台', browse: '選擇電台', play: '播放電台', pause: '暫停電台', next: '下一個電台', live: '直播', paused: '已暫停', connecting: '正在連線', error: '無法播放', retry: '重試', search: '搜尋電台…', volume: '音量', mute: '靜音', unmute: '取消靜音', save: '為電台加上星號', unsave: '取消星號', pinned: '已加星號', stations: '電台', visit: '造訪電台網站', noResults: '找不到電台', searchHint: '按名稱搜尋，例如 jazz、ambient 或 house。', searchError: '暫時無法搜尋，精選電台仍可使用。', searching: '正在搜尋', directory: '搜尋由 Radio Browser 提供', note: '直播電台 · 下一首會切換電台', streamError: '無法連線，請重試或選擇其他電台。', close: '關閉電台', nowPlaying: '正在播放', elsewhere: '已暫停，正在其他視窗播放', 'chillsynthDescription': '輕鬆專注 · 溫暖合成器', 'nightrideDescription': '合成器浪潮 · 深夜', 'darksynthDescription': '暗黑電子 · 充滿能量', 'spacesynthDescription': '宇宙合成器 · 復古未來', 'paradise-mainDescription': '多元風格 · 人工精選', 'paradise-mellowDescription': '放慢節奏' }
}

// Disk plugins are not scanned by Tailwind. Only plugin layout lives here;
// Button, SearchField and Popover own their own chrome.
const CSS = `
.hermes-radio-podcasts-link{display:block;width:100%;padding:10px 12px;margin-bottom:8px;border:1px solid var(--ui-stroke-secondary);border-radius:8px;background:var(--ui-control-background,transparent);color:var(--ui-text-primary);font:inherit;text-align:left;cursor:pointer}
.hermes-radio-podcasts-link:hover{background:var(--ui-control-hover-background)}
.hermes-radio-next{display:flex;align-items:center;width:12px;height:12px}
.hermes-radio-signal{height:48px;padding:5px 6px 0;min-width:0}
.hermes-radio-track{display:flex;align-items:center;gap:5px;height:19px;min-width:0;font-size:11px;line-height:16px;color:var(--ui-text-secondary)}
.hermes-radio-track-text{overflow:hidden;white-space:nowrap;text-overflow:ellipsis;min-width:0}
.hermes-radio-track[data-track=true]{color:var(--ui-text-primary)}
.hermes-radio-artist{min-width:0;max-width:55%;flex-shrink:1;font-size:inherit;font-weight:inherit}
.hermes-radio-artist>span{overflow:hidden;text-overflow:ellipsis}
.hermes-radio-track-separator{flex-shrink:0;color:var(--ui-text-quaternary)}
.hermes-radio-action-icon{display:flex;align-items:center;justify-content:center;width:12px;height:12px;flex-shrink:0;overflow:hidden}
.hermes-radio-website{display:flex;width:24px;height:24px;flex-shrink:0}
.hermes-radio-search-field{flex:1;min-width:0}
.hermes-radio-search-field input{flex:1;width:0;min-width:0}
.hermes-radio-search-loader{display:flex;align-items:center;justify-content:center;width:16px;flex-shrink:0;font-size:12px;color:var(--ui-text-tertiary)}
@media(hover:none){.hermes-radio-pin{opacity:1;pointer-events:auto}}
.hermes-radio-volume-space{flex:1;min-width:6px}

.hermes-radio-panel{width:420px;max-width:calc(100vw - 28px);max-height:min(calc(100vh - 48px),var(--radix-popover-content-available-height,calc(100vh - 48px)));overflow:hidden auto;overscroll-behavior:contain;padding:0!important;background:#000000!important;backdrop-filter:none;border:1px solid #1c1c1d;border-radius:calc(14px * var(--pm-corner-k,1));corner-shape:var(--pm-corner-shape,round);font-family:var(--t3-label-font,Georgia,serif)}
.hermes-radio-panel>span:has([data-slot=popover-arrow]){display:none!important}
/* Library view ("Your library"): flat, hairlines only. Tokens follow design-spec/Library.dc.html. */
.hel-root{--hel-bg:#000000;--hel-line:#1c1c1d;--hel-edge:#222223;--hel-edge-strong:#2a2a2b;--hel-current:#151516;--hel-hover:rgba(255,255,255,.05);--hel-ink:#ededed;--hel-ink-soft:#d6d6d6;--hel-ink-2:#a8a8a8;--hel-ink-3:#8a8a8a;--hel-ink-4:#7d7d7d;--hel-ink-5:#5c5c5c;--hel-accent:var(--ui-accent,#346bf1);--hel-tab-on:#fff;container-type:inline-size;box-sizing:border-box;background:var(--hel-bg);color:var(--hel-ink-soft);font-family:inherit;font-size:14.5px;line-height:1.3;text-align:left}
.hermes-episode-library{padding:18px 20px 14px}
.hel-root :is(input,select,button,summary){box-sizing:border-box;font-family:inherit;min-width:0}
.hel-root :is(button,select,summary){cursor:pointer}
.hel-root :focus-visible{outline:2px solid var(--hel-accent);outline-offset:2px}
.hel-root h4{margin:0;font-size:15.5px;line-height:1.3;font-weight:400;color:var(--hel-ink);overflow-wrap:anywhere}
.hel-tabs{display:flex;flex-wrap:wrap;gap:0 22px;border-bottom:1px solid rgb(255 255 255 / 9%)}
.hel-root .hel-tabs button{margin:0;padding:8px 1px;border:0;border-radius:0;background:none;font:400 15px/1.4 Michelangelus,Georgia,serif;font-variant-caps:small-caps;letter-spacing:.045em;white-space:nowrap;color:#9a9a9a}
.hel-root .hel-tabs button:hover{color:var(--hel-ink)}
.hel-root .hel-tabs button[aria-selected=true]{color:var(--hel-tab-on)}
.hel-group{display:flex;align-items:baseline;justify-content:space-between;gap:12px;margin:24px 0 6px;font-size:12.5px;font-weight:400;line-height:1.3;color:var(--hel-ink-3)}
.hel-group-count{color:var(--hel-ink-5);font-variant-numeric:tabular-nums;text-align:right}
summary.hel-group{list-style:none}summary.hel-group::-webkit-details-marker{display:none}
.hel-row-sub{display:block;min-width:0;font-size:12px;line-height:1.3;color:var(--hel-ink-4);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.hel-searchrow{display:flex;align-items:center;gap:10px;height:40px;padding:0;border-bottom:1px solid var(--hel-line);color:var(--hel-ink-3)}
.hel-searchrow:focus-within{border-bottom-color:var(--hel-ink-5)}
.hel-searchrow>svg{flex:none}
.hel-searchrow .hermes-radio-search-field{flex:1 1 0;min-width:0;height:100%;padding:0;border:0;border-radius:0;background:none;box-shadow:none}
.hel-root .hel-searchrow input{flex:1 1 0;width:0;min-width:0;height:auto;padding:0;border:0;border-radius:0;outline:none;background:none;box-shadow:none;color:var(--hel-ink);font-size:15px;line-height:1.3}
.hel-searchrow input::placeholder{color:var(--hel-ink-3)}
.hel-root input.hel-range{-webkit-appearance:none;appearance:none;flex:none;width:120px;height:14px;margin:0;padding:0;border:0;background:none;cursor:pointer;--hel-fill:0%}
.hel-root input.hel-range::-webkit-slider-runnable-track{height:4px;border-radius:2px;background:linear-gradient(to right,var(--hel-ink-soft) var(--hel-fill),var(--hel-line) var(--hel-fill))}
.hel-root input.hel-range::-webkit-slider-thumb{-webkit-appearance:none;appearance:none;width:10px;height:10px;margin-top:-3px;border:0;border-radius:50%;background:var(--hel-ink)}
.hel-root input.hel-range:disabled{opacity:.5;cursor:default}
.hel-control{height:28px;max-width:100%;padding:0 10px;border:1px solid var(--hel-edge);border-radius:6px;background:none;font-size:12.5px;line-height:1.2;white-space:nowrap;color:var(--hel-ink-soft)}
.hel-control:hover:not(:disabled){background-color:var(--hel-hover)}
.hel-control:disabled{opacity:.5;cursor:wait}
.hel-copy{min-width:0;flex:1 1 0;display:flex;flex-direction:column;gap:2px}
.hel-btn{flex:none;height:28px;padding:0 10px;border:1px solid var(--hel-edge-strong);border-radius:6px;background:none;font-size:12.5px;line-height:1.2;white-space:nowrap;color:var(--hel-ink)}
.hel-btn:hover:not(:disabled){background:var(--hel-hover)}
.hel-btn:disabled{opacity:.5;cursor:wait}
.hel-play{min-width:68px}
.hel-empty{margin:0;padding:20px 0;font-size:13px;line-height:1.5;color:var(--hel-ink-4)}
.hel-error{margin:12px 0 0;padding:4px 0 4px 10px;border-left:2px solid var(--hel-accent);font-size:12.5px;line-height:1.5;color:var(--hel-ink)}
.hel-row{display:flex;align-items:center;gap:16px;margin:0 -10px;padding:8px 10px;border-radius:8px}
.hel-row:hover{background:var(--hel-hover)}
.hel-playlist{gap:12px;padding:0 10px}
.hel-check{flex:1 1 0;min-width:0;min-height:36px;display:flex;align-items:center;gap:12px;cursor:pointer}
.hel-check>span{min-width:0;font-size:15.5px;line-height:1.3;color:var(--hel-ink);overflow-wrap:anywhere}
.hel-root input[type=checkbox]{-webkit-appearance:none;appearance:none;flex:none;width:14px;height:14px;margin:0;padding:0;border:1px solid #3a3a3b;border-radius:4px;background:none center/9px 9px no-repeat;cursor:pointer}
.hel-root input[type=checkbox]:checked{border-color:var(--hel-accent);background-color:var(--hel-accent);background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23ffffff' stroke-width='3.4' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m5 12 5 5 9-10'/%3E%3C/svg%3E")}
.hel-root input[type=checkbox]:disabled{opacity:.5;cursor:wait}
.hel-quiet{flex:none;height:28px;padding:0;border:0;background:none;font-size:12px;white-space:nowrap;color:var(--hel-ink-2)}
.hel-quiet:hover:not(:disabled){color:var(--hel-ink)}
.hel-quiet:disabled{opacity:.5;cursor:wait}
.hel-buttons{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:12px}
.hel-buttons>span,.hel-buttons>label{font-size:12.5px;color:var(--hel-ink-4)}
.hel-buttons>label{display:flex;align-items:center;gap:10px}
.hel-now{padding-top:14px;margin-top:12px;border-top:1px solid var(--hel-line)}
.hel-now-title{margin:0;font-size:15.5px;font-weight:400;line-height:1.3;color:var(--hel-ink)}
.hel-now-meta{font-size:11px;color:var(--ui-text-tertiary,#999);margin:6px 0}
.hel-root .hel-now-meta{font-size:12px;line-height:1.5;color:var(--hel-ink-4)}
.hel-now .hermes-radio-action{width:30px;height:30px;padding:0;border:0;border-radius:6px;background:transparent;color:var(--hel-ink-soft)}
.hel-now .hermes-radio-action-icon{width:14px;height:14px}
.hel-now a{font-size:12.5px;text-decoration:none;color:var(--hel-ink-2)}
.hel-now a:hover{color:var(--hel-ink)}
/* The sidebar's small window. Its tabs stay in sight; the player beside it has the place, the next station and the volume. */
.hermes-episode-library:not([data-embedded=true]){padding:0 20px 22px}
.hermes-episode-library:not([data-embedded=true])>.hel-tabs{position:sticky;top:0;z-index:6;margin:0 -20px;padding:10px 20px 0;background:var(--hel-bg)}
@container (max-width:560px){
.rd .hn-lead .hn-row-title{font-size:30px}
.hel-root input.hel-range.hel-vol{width:84px}
}
/* Radio, Podcasts, News and Music, on the Media page and in the sidebar's small window, in the format of Artifacts and Scheduled jobs: what matters now at the top, then one line a
   thing on hairlines, across the whole page. The search and the page's actions stand on the line of the tabs. */
.md .md-body:has(.rd:not(.rd-foot)){max-width:none}
.md .md-body .hermes-episode-library:has(.rd:not(.rd-foot)){padding-top:0}
.rd{--rd-face:var(--pm-field-font,var(--pm-frame-font,Georgia,serif));--rd-read:Michelangelus,Georgia,serif;--rd-white:#fff;--rd-ink:#ededed;--rd-lead:#b4b4b4;--rd-soft:#a8a8a8;--rd-quiet:#8f8f8f;--rd-line:rgb(255 255 255 / 9%);color:var(--rd-ink)}
.rd,.rd *{box-sizing:border-box}
.rd-tools{position:relative;z-index:3;display:flex;align-items:center;justify-content:flex-end;gap:2px;width:fit-content;height:30px;margin-left:auto}
.md .rd-tools{margin-top:-36px}
.rd .rd-find{gap:8px;width:232px;height:30px;margin:0;border:0;color:var(--rd-soft)}
.rd .rd-find:not(:last-child){margin-right:10px}
.rd-find>svg{color:var(--rd-soft)}
.rd-tools .hel-icon-act{color:var(--rd-soft)}
.rd-tools>:is(.hel-icon-act,.hn-menu-wrap):last-child{margin-right:-7px}
.rd-tools .hel-icon-svg,.rd-picks .hel-icon-svg,.rd-more .hel-icon-svg{width:17px;height:17px;stroke-width:1.5}
.rd .rd-find .hermes-radio-search-field{display:flex;align-items:center;opacity:1}
.rd.rd .rd-find input{font-size:13.5px}
.rd .rd-find input::placeholder{color:var(--rd-soft)!important;opacity:1!important}
.rd-air{display:grid;grid-template-columns:48px auto minmax(80px,1fr) auto;align-items:center;gap:0 20px;margin-top:14px;padding:30px 0 26px;border-bottom:1px solid var(--rd-line)}
.rd .rd-go{display:grid;place-items:center;width:48px;height:48px;padding:0;border:0;border-radius:calc(14px * var(--pm-corner-k,1.2));corner-shape:var(--pm-corner-shape,squircle);background:#fff;color:#000}
.rd .rd-go:hover{background:#dcdcdc}
.rd .rd-go svg{width:22px;height:22px}
.rd-name{min-width:0}
.rd .rd-name h2{margin:0;font:400 44px/1 var(--rd-read);letter-spacing:-.02em;color:var(--rd-white)}
.rd .rd-name h2 button{display:block;max-width:min(26rem,42cqw);overflow:hidden;margin:0 0 -10px;padding:0 4px 10px 0;border:0;background:none;color:inherit;font:inherit;letter-spacing:inherit;text-align:left;text-overflow:ellipsis;white-space:nowrap}
.rd .rd-song{max-width:min(26rem,42cqw);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin:7px 0 0;font:400 13.5px/18px var(--rd-face);color:var(--rd-soft)}
.rd-song a{color:inherit;text-decoration:none}
.rd-song a:hover{color:var(--rd-white)}
.rd .rd-air .aud-meter{height:44px;margin:0;color:#8a8a8a}
.rd-side{display:flex;align-items:center;gap:6px}
.rd .rd-side .hermes-radio-action{width:32px;height:32px;padding:0;border-radius:8px;color:var(--rd-soft)}
.rd .rd-side .hermes-radio-action:hover{background:#141414;color:var(--rd-white)}
.rd .rd-side .hermes-radio-action-icon{width:14px;height:14px}
.rd ul{list-style:none;margin:0;padding:0}
.rd-row{display:flex;align-items:center;height:46px;border-bottom:1px solid var(--rd-line)}
.rd .rd-open{display:flex;align-items:center;flex:1 1 0;min-width:0;height:100%;padding:0;border:0;background:none;color:var(--rd-ink);font:400 15px/20px var(--rd-face);text-align:left;white-space:nowrap}
.rd-mark{display:grid;place-items:center;flex:none;width:16px;height:16px;margin-right:8px;font-size:12px;color:#7d7d7d}
.rd-mark svg,.rd-go svg{fill:currentColor}
.rd-open:hover :is(b,.rd-mark),.rd-row[data-on=true] :is(b,.rd-mark,.rd-fact){color:var(--rd-white)}
.rd-open b{flex:0 1 auto;min-width:0;overflow:hidden;font-weight:400;text-overflow:ellipsis}
.rd-open>span:last-child:not(.rd-mark){flex:0 1000 auto;min-width:0;margin-left:14px;overflow:hidden;font:400 14.5px/20px var(--rd-read);text-overflow:ellipsis;color:var(--rd-quiet)}
.rd-fact{flex:none;margin:0 14px 0 20px;font:400 12px/20px var(--rd-face);color:var(--rd-quiet)}
.rd .rd-star{width:28px;height:28px;margin-right:-5px;color:var(--rd-quiet)}
.rd-star svg{width:16px;height:16px;stroke-width:1.5}
.rd .rd-star:is(:hover,[aria-pressed=true]){color:var(--rd-white)}
.rd-open:disabled{cursor:default}
.rd-open:disabled b{color:var(--rd-quiet)}
.rd-row:focus-visible{outline:2px solid var(--hel-accent);outline-offset:-2px;border-radius:8px}
.rd-row{position:relative;scroll-margin:12px 0}
.rd-head{display:flex;align-items:center;justify-content:space-between;gap:8px 24px;padding:20px 0 5px;border-bottom:1px solid var(--rd-line)}
.rd .rd-head h2{display:flex;align-items:baseline;gap:10px;min-width:0;min-height:20px;margin:4px 0;overflow:hidden;font:400 15px/20px var(--rd-face);font-variant-caps:small-caps;letter-spacing:.045em;text-overflow:ellipsis;white-space:nowrap;color:var(--rd-quiet)}
.rd .rd-head h2 small{font-size:12px;font-variant-caps:normal;letter-spacing:0;font-variant-numeric:tabular-nums}
.rd-tools+.rd-part>.rd-head{padding-top:34px}
.rd-picks{display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:0 16px}
.rd.rd .rd-picks select{padding:3px 15px 3px 0;border:0;font:400 12.5px/20px var(--rd-face)!important;color:var(--rd-soft)}
.rd.rd .rd-picks select:is(:hover,:focus-visible){color:var(--rd-white)}
.rd-picks .hel-icon-act{width:28px;height:28px;margin:0 -6px}
.rd-picks :is(.hel-act,.hel-shown){font:400 12.5px/20px var(--rd-face)}
/* An episode: its length and day in columns, its other actions over them while it is pointed at. */
.rd-long{width:88px;margin:0;text-align:right;font-variant-numeric:tabular-nums}
.rd-long[data-begun]{color:var(--hel-ink-soft)}
.rd-day{width:102px;margin:0;text-align:right;font-variant-numeric:tabular-nums}
.rd-more{position:absolute;inset:0 0 1px auto;display:flex;align-items:center;gap:2px;padding-left:44px;background:linear-gradient(to right,transparent,var(--hel-bg) 36px);opacity:0;pointer-events:none}
.rd-more .hel-icon-act{color:var(--rd-soft)}.rd-more .hel-icon-act:hover{color:var(--rd-white)}
.rd-row:is(:hover,:focus-within)>.rd-more{opacity:1;pointer-events:auto}
.rd-more>:last-child{margin-right:-6px}
.rd-row[data-state=played] b{color:var(--rd-quiet)}
.rd-row[data-state=played] .rd-open:hover b,.rd-row[data-on=true][data-state=played] b{color:var(--rd-white)}
.rd-mark .hel-icon-svg{width:15px;height:15px;fill:none;stroke-width:1.7}
/* What is being listened to, or was last. */
.rd .rd-pod h2{font-size:34px;line-height:1.1}
.rd .rd-pod h2 :is(button,span){display:block;margin:0 0 -8px;padding:0 4px 8px 0;max-width:min(31rem,44cqw);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rd-sound{min-width:0}
.rd .rd-sound .aud-meter{height:36px;margin:0 0 6px}
.rd-foot .rd-sound .aud-meter{height:22px;margin:0 0 2px}
.rd-seek{display:flex;align-items:center;gap:14px;min-width:0;font:400 12px/20px var(--rd-face);font-variant-numeric:tabular-nums;color:var(--rd-quiet)}
.rd.rd .rd-seek input{flex:1 1 0;width:0;min-width:0;opacity:1}
.rd-skip svg{display:block;width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.5;stroke-linecap:round;stroke-linejoin:round}
.rd-solid svg{fill:currentColor}
.rd-pod .rd-side{margin-right:-7px}
/* The same, slim, at the foot of the other tabs while an episode is on. */
.rd-foot{position:sticky;bottom:0;z-index:4;margin-top:-1px;border-top:1px solid var(--rd-line);background:var(--hel-bg)}
.rd .rd-pod+.rd-video video{max-height:40vh}
.rd-foot .rd-air{grid-template-columns:36px auto minmax(80px,1fr) auto;margin:0;padding:12px 0;border:0}
.rd-foot .rd-go{width:36px;height:36px;border-radius:calc(10px * var(--pm-corner-k,1.2))}
.rd-foot .rd-go svg{width:16px;height:16px}
.rd.rd-foot .rd-pod h2{font-size:19px;line-height:1.2}
.rd.rd-foot .rd-song{margin-top:3px;font-size:12px}
.rd-video:not(:empty){padding-top:20px}
/* Covers in a row (shows) or a grid (starred playlists). */
.rd .rd-shelf{display:flex;gap:24px;padding:20px 0 6px;overflow-x:auto;overscroll-behavior-x:contain;scrollbar-width:none}
.rd .rd-covers{display:grid;grid-template-columns:repeat(auto-fill,minmax(184px,1fr));gap:24px;padding:20px 0 6px}
.rd-shelf>li{flex:none;width:124px}
.rd-covers>li{position:relative;min-width:0}
.rd .rd-cover{display:block;width:100%;padding:0;border:0;background:none;text-align:left;color:var(--rd-ink)}
.rd-cover:focus-visible{border-radius:20px}
.rd-cover .hel-cover{width:100%!important;height:auto!important;aspect-ratio:1;border-radius:24px!important}
.rd-cover b{display:block;margin-top:10px;overflow:hidden;font:400 13.5px/18px var(--rd-face);text-overflow:ellipsis;white-space:nowrap}
.rd-cover small{display:block;overflow:hidden;font:400 13.5px/18px var(--rd-read);text-overflow:ellipsis;white-space:nowrap;color:var(--rd-quiet)}
.rd-cover:hover b{color:var(--rd-white)}
.rd-covers .rd-over{position:absolute;top:8px;right:8px;display:flex;border-radius:12px;corner-shape:var(--pm-corner-shape,round);background:rgb(0 0 0 / 72%);opacity:0}
.rd-covers>li:is(:hover,:focus-within) .rd-over{opacity:1}
.rd-over .hel-icon-act{color:#ededed}
.rd-thumb{display:block;margin-right:12px}
.rd-row>.rd-star+.hel-icon-act{margin-right:-7px}
.pl-back{display:flex;align-items:center;gap:7px;height:30px;padding:0;border:0;background:none;font:400 13.5px/20px var(--rd-face)!important;color:var(--rd-soft)}
.pl-back:hover{color:var(--rd-white)}
.pl-back svg{stroke-width:1.6}
.rd .rd-tools .hel-icon-act+.pl-back{margin-left:12px}
.pl-top{display:grid;grid-template-columns:148px minmax(0,1fr) auto;align-items:end;gap:0 26px;margin-top:20px;padding:26px 0 28px;border-bottom:1px solid var(--rd-line)}
.pl-cover .hel-cover{border-radius:26px!important}
.rd .pl-top h2{margin:0 0 -8px;padding-bottom:8px;overflow:hidden;font:400 52px/1.04 var(--rd-read);letter-spacing:-.022em;text-overflow:ellipsis;white-space:nowrap;color:var(--rd-white)}
.rd .pl-top p{margin:10px 0 0;font:400 13.5px/18px var(--rd-face);color:var(--rd-soft)}
.pl-now{display:flex;align-items:flex-end;gap:14px;height:42px;margin:4px 0 -4px;font:400 12px/20px var(--rd-face);font-variant-numeric:tabular-nums;white-space:nowrap;color:var(--rd-quiet)}
.pl-now b{flex:0 1 auto;min-width:0;overflow:hidden;font-weight:400;text-overflow:ellipsis;color:var(--rd-ink)}
.pl-sound{display:block;flex:1 1 160px;min-width:80px;max-width:420px}
.rd .pl-sound .aud-meter{height:26px;margin:0 0 4px;color:#8a8a8a}
.rd.rd .pl-sound input{display:block;width:100%;opacity:1}
.pl-skips{display:flex;flex:none;margin:0 0 -4px -6px}
.pl-act{display:flex;align-items:center;gap:10px}
.rd .pl-open{height:34px;padding:0 16px;border:0;border-radius:calc(9px * var(--pm-corner-k,1.2));corner-shape:var(--pm-corner-shape,round);background:var(--rd-white);font:400 13.5px/1 var(--rd-face);white-space:nowrap;color:var(--hel-bg)}
.rd .pl-open:hover{background:#dcdcdc}
.pl-art{position:relative;flex:none;width:32px;height:32px;margin-right:12px}
.pl-art i{position:absolute;inset:0;display:grid;place-items:center;font-style:normal;color:var(--rd-white);opacity:0}
.pl-art i svg{fill:currentColor}
.pl-row:is([data-on=true],:hover,:focus-within) .pl-art i{opacity:1}
.pl-row:is([data-on=true],:hover,:focus-within) .pl-art .hel-cover{opacity:.35}
.rd .pl-album{width:27%;margin:0 20px;overflow:hidden;font:400 14.5px/20px var(--rd-read);text-overflow:ellipsis;white-space:nowrap}
.rd .pl-long{width:44px;margin:0;text-align:right;font-variant-numeric:tabular-nums}
.rd .pl-row .rd-bin{width:28px;height:28px;color:var(--rd-soft)}.rd .pl-row .rd-bin:hover{color:var(--rd-white)}
.pl-row .rd-bin .hel-icon-svg{width:16px;height:16px;stroke-width:1.6}
.rd-bin{opacity:0}.rd-row:is(:hover,:focus-within) .rd-bin{opacity:1}
.rd .rd-more .rd-star,.rd .rd-row .rd-bin{margin-right:0}
.rd>:is(.hel-addfeed,.hn-feeds){margin-top:26px}
.rd-finding{padding-top:20px}
.rd .rd-note{margin:0;padding:22px 0 0;max-width:46rem;font:400 14.5px/1.5 var(--rd-read);color:var(--rd-quiet)}
@container (max-width:760px){
.rd .rd-tools{width:auto;margin:12px 0 0}
.rd .rd-find{flex:1 1 0;width:auto}
.rd-head{flex-wrap:wrap}
.rd .rd-head h2{flex:none;max-width:100%}
.rd-foot .rd-sound,.rd-foot .rd-side{display:none}
.rd-day{display:none}
.rd-row>:is(.rd-long,.pl-long){display:block;width:auto;margin-left:12px}
.pl-top{grid-template-columns:96px minmax(0,1fr);gap:16px;margin-top:0}
.pl-cover .hel-cover{width:96px!important;height:96px!important;border-radius:20px!important}
.rd .pl-top h2{font-size:30px}
.pl-act{grid-column:1/-1}
.pl-act .rd-star{order:1}
.pl-now{gap:10px}
.hn .rd-row>.rd-day{display:block;width:auto;margin-left:12px}
.rd .rd-pod h2{font-size:26px}
.rd .rd-pod h2 :is(button,span){max-width:100%}
.rd-pod .rd-sound{grid-column:1/-1}
.rd-air{grid-template-columns:48px minmax(0,1fr);gap:16px;margin-top:0}
.rd .rd-name h2{font-size:34px}
.rd .rd-name :is(h2 button,.rd-song){max-width:100%}
.rd .rd-song{white-space:normal}
.rd .rd-air .aud-meter,.rd .pl-sound .aud-meter,.rd-fact{display:none}
.rd-side{grid-column:1/-1;margin-left:-9px}
}
@container (max-width:460px){
.rd-air{grid-template-columns:40px minmax(0,1fr);gap:14px;padding:20px 0 18px}
.rd .rd-go{width:40px;height:40px;border-radius:calc(12px * var(--pm-corner-k,1.2))}
.rd .rd-go svg{width:18px;height:18px}
.rd .rd-name h2,.rd .rd-pod h2{font-size:24px;line-height:1.1}
.rd .rd-song{margin-top:4px;font-size:12.5px;white-space:nowrap}
.rd-tools+.rd-part>.rd-head{padding-top:18px}
.rd .rd-shelf{gap:14px;padding:16px 0 4px}
.rd-shelf>li{width:94px}
.pl-top{grid-template-columns:72px minmax(0,1fr);gap:14px;padding:16px 0 18px}
.pl-cover .hel-cover{width:72px!important;height:72px!important;border-radius:16px!important;font-size:32px!important}
.rd .pl-top h2{font-size:24px}
.pl-now b{display:none}
.rd .rd-covers{grid-template-columns:repeat(3,minmax(0,1fr));gap:16px 14px;padding:16px 0 4px}
.rd-cover .hel-cover{border-radius:16px!important;font-size:40px!important}
.rd-cover b{margin-top:8px}
.rd-covers .rd-over{top:4px;right:4px;border-radius:10px}
.rd-over .hel-icon-act{width:28px;height:28px}
}
.hel-music>p:first-child{margin:14px 0 0}
.hermes-radio-native-indicator{grid-column:1/-1;grid-row:1}.hermes-radio-progress{display:none}.hermes-radio-progress input{display:block;width:100%;accent-color:var(--ui-accent,#346bf1);height:4px;margin:4px 0 8px;padding:0}.hermes-radio-progress>div{display:flex;justify-content:space-between;font-size:11px;font-variant-numeric:tabular-nums;color:var(--ui-text-tertiary,#999)}
/* The Audio section of the Workspace sidebar. The name of what is on is the one loud thing; everything else is the
   sidebar's own lettering and greys. No boxes: the play button is the only filled shape. */
.aud{--aud-ink:var(--ui-text-primary,#ededed);--aud-soft:color-mix(in srgb,var(--aud-ink) 66%,transparent);--aud-line:color-mix(in srgb,var(--aud-ink) 18%,transparent);display:flex;flex-direction:column;min-width:0;padding:4px 0 10px;font:400 var(--pm-type-note,12px)/1.4 var(--pm-frame-font,inherit);font-style:normal;color:var(--aud-ink)}
.aud :is(button,input){margin:0;font-family:inherit}
.aud :focus-visible{outline:2px solid var(--ui-accent,#fff);outline-offset:2px}
.aud p{margin:0}
/* A sound's own picture, whole, beside its title. */
.aud-now[data-art]{display:flex;align-items:center;gap:12px}
.aud-now[data-art]>div{flex:1 1 0;min-width:0}
/* Beside a picture the words have half the column: a little smaller, and more lines, so an essay's name is whole. */
.aud-now[data-art] .aud-title{font-size:21px;-webkit-line-clamp:6}
.aud-art{display:block;flex:none;width:auto;height:auto;max-width:44%;max-height:112px;border-radius:12px}
@supports (corner-shape:squircle){.aud-art{corner-shape:squircle}}
.aud-title{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden;font:400 23px/1.12 Michelangelus,"Iowan Old Style",Georgia,serif;letter-spacing:-.01em;overflow-wrap:anywhere;text-wrap:balance}
.aud-under{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;margin-top:4px!important;color:var(--aud-soft)}
.aud-under a{color:inherit;text-decoration:none}
.aud-under a:hover{color:var(--aud-ink);text-decoration:underline;text-underline-offset:3px;text-decoration-thickness:1px}
.aud-video:not(:empty){margin-top:10px}
.aud-video video{display:block;width:100%;border-radius:6px}
.aud-meter{display:block;width:100%;height:34px;margin:10px 0 8px;color:var(--aud-ink)}
.aud .aud-range{-webkit-appearance:none;appearance:none;display:block;width:100%;height:14px;padding:0;border:0;background:none;cursor:pointer;--hel-fill:0%}
.aud .aud-range::-webkit-slider-runnable-track{height:2px;border-radius:1px;background:linear-gradient(to right,var(--aud-ink) var(--hel-fill),var(--aud-line) var(--hel-fill))}
.aud .aud-range::-webkit-slider-thumb{-webkit-appearance:none;appearance:none;width:10px;height:10px;margin-top:-4px;border:0;border-radius:50%;background:var(--aud-ink);opacity:0;transition:opacity .12s ease-out}
.aud .aud-range:is(:hover,:focus-visible)::-webkit-slider-thumb{opacity:1}
.aud .aud-range:disabled{opacity:.5;cursor:default}
.aud-times{display:flex;justify-content:space-between;margin:1px 0 6px;font-variant-numeric:tabular-nums;color:var(--aud-soft)}
.aud-controls{display:flex;align-items:center;gap:4px;margin-left:-6px}
.aud .aud-act{display:grid;place-items:center;flex:none;width:28px;height:28px;padding:0;border:0;border-radius:50%;background:none;color:var(--aud-soft);cursor:pointer}
.aud .aud-act:hover:not(:disabled){background:none;color:var(--aud-ink)}
.aud-act:disabled{opacity:.4;cursor:default}
.aud-act svg{display:block;width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}
.aud-solid svg{fill:currentColor}
/* Two classes each: the sidebar's rule for every button would take the circle and the greys away. */
.aud .aud-play{width:36px;height:36px;background:#fff;color:#000}
.aud .aud-play:hover:not(:disabled){background:color-mix(in srgb,var(--aud-ink) 86%,#000);color:#000}
.aud-volume{display:flex;align-items:center;flex:1 1 0;min-width:0;max-width:110px;margin-left:auto}
.aud-volume .aud-range{flex:1 1 0;min-width:0}
.aud-tabs{display:flex;gap:16px;margin:20px 0 4px}
.aud .aud-tabs button{position:relative;padding:0 0 4px;border:0;background:none;font-size:var(--pm-type-row,13.5px);line-height:1.3;color:var(--aud-soft);cursor:pointer}
.aud.aud .aud-tabs button:is(:hover,[aria-selected=true]){background:none;color:#fff}
.aud-list{list-style:none;margin:0 -8px;padding:0}
/* As a row of the Workspace column: mark, 8px, words from 24px; 28px high. */
.aud .aud-row{display:flex;align-items:flex-start;gap:8px;width:100%;min-height:28px;padding:5px 8px;border:0;border-radius:8px;background:none;color:var(--aud-ink);text-align:left;cursor:pointer}
.aud-row:hover{background:color-mix(in srgb,var(--aud-ink) 7%,transparent)}
.aud .aud-row:focus-visible{outline-offset:-2px}
.aud-row-copy{flex:1 1 0;min-width:0;display:flex;flex-direction:column;gap:1px}
.aud-row-title,.aud-row-sub{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.aud-row-title{font-family:var(--pm-field-font,inherit);font-size:var(--pm-type-row,13.5px);line-height:18px}
.aud-row-sub{color:var(--aud-soft)}
.aud-row-mark{flex:none;display:grid;place-items:center;width:16px;height:18px;color:var(--aud-soft)}
.aud-row-mark .hel-cover{margin:-1px -2px}
.aud-row-mark svg{width:14px;height:14px;fill:currentColor}
.aud-row-mark .aud-line{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round}
.aud:has(.aud-line):not(:has(.aud-mac)) .aud-more{display:none}
.aud-row:is(:hover,:focus-visible,[aria-current]) .aud-row-mark{color:var(--aud-ink)}
.aud-beat{display:flex;align-items:flex-end;gap:2px;height:11px;font-style:normal}
.aud-beat b{width:2px;height:100%;background:currentColor;transform-origin:50% 100%;transform:scaleY(.35);animation:aud-beat .9s ease-in-out infinite alternate}
.aud-beat b:nth-child(2){animation-duration:.62s;animation-delay:-.4s}.aud-beat b:nth-child(3){animation-duration:.76s;animation-delay:-.2s}
@keyframes aud-beat{to{transform:scaleY(1)}}
.aud-note{padding:5px 0 5px 24px;color:var(--aud-soft)}
.aud .aud-more{align-self:flex-start;margin-top:0;padding:5px 0 5px 24px;border:0;background:none;font-size:var(--pm-type-note,12px);color:var(--aud-soft);cursor:pointer}
.aud .aud-more:hover:not(:disabled){background:none;color:var(--aud-ink)}
@media(prefers-reduced-motion:reduce){.aud-beat b{animation:none;transform:scaleY(.7)}}
/* Podcasts (Media page and the small window). Quiet and bookish: plain text
   tabs, line icons for actions, plain upright words where words read better, no
   boxes or filled fields; upright type throughout; the hover highlight takes its
   corner from the theme (--pm-corner-k). */
.hel-root{--hel-face:var(--t3-label-font,Michelangelus,"Iowan Old Style",Georgia,serif);--hel-rule:color-mix(in srgb,var(--hel-ink) 30%,transparent);--hel-radius:calc(8px * var(--pm-corner-k,1));font-family:Michelangelus,"Iowan Old Style",Georgia,serif;font-style:normal}
.hel-root :is(*,*::before,*::after){font-style:normal}
/* Fields read in the reading face too (the app's own input rule would set them in system sans). */
.hel-root.hel-root :is(input,select,textarea),.hel-root.hel-root :is(input,textarea)::placeholder{font-family:Michelangelus,"Iowan Old Style",Georgia,serif!important;font-weight:400}
.hel-tabs button:focus-visible{outline-offset:-2px;border-radius:8px}
.hel-act{display:inline;margin:0;padding:0;border:0;border-radius:0;background:none;font:400 14.5px/1.4 var(--hel-face);color:var(--hel-ink-2);text-decoration:underline;text-decoration-color:var(--hel-rule);text-decoration-thickness:1px;text-underline-offset:3px;white-space:nowrap}
.hel-act:hover:not(:disabled),.hel-act:focus-visible{color:var(--hel-ink);text-decoration-color:var(--hel-ink)}
.hel-act:disabled{opacity:.42;cursor:default}
.hel-icon-act{display:inline-flex;align-items:center;justify-content:center;flex:none;width:30px;height:30px;margin:0;padding:0;border:0;border-radius:var(--hel-radius);background:none;color:var(--hel-ink-3);cursor:pointer}
.hel-icon-act:is(:hover,:focus-visible,[aria-expanded=true],[aria-pressed=true],.hel-on):not(:disabled){color:var(--hel-ink)}
.hel-root .hel-icon-act:focus-visible{outline:2px solid var(--hel-accent);outline-offset:0}
.hel-icon-act:disabled{opacity:.35;cursor:default}
.hel-icon-svg{display:block;pointer-events:none}
.hel-spin .hel-icon-svg{animation:hel-spin 1s linear infinite}
@keyframes hel-spin{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){.hel-spin .hel-icon-svg{animation:none}}
.hel-acts{display:flex;align-items:center;gap:6px}
.hel-show{display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:10px 28px;margin:26px 0 0}
.hel-root .hel-show-title{margin:0;font-size:27px;line-height:1.15;font-weight:600;color:var(--hel-ink);overflow-wrap:anywhere}
.hel-note{margin:10px 0 0;font-size:14px;line-height:1.4;color:var(--hel-ink-2)}
.hel-pick{display:inline-flex;align-items:baseline;gap:8px;min-width:0}
.hel-date-label{font-size:14px;color:var(--hel-ink-4)}
.hel-root .hel-pick :is(select,input){-webkit-appearance:none;appearance:none;field-sizing:content;max-width:15em;height:auto;margin:0;padding:3px 15px 3px 0;border:0;border-bottom:1px solid transparent;border-radius:0;background:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='9' height='9' viewBox='0 0 24 24' fill='none' stroke='%238a8a8a' stroke-width='2.4' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E") no-repeat right 1px center;color:var(--hel-ink);font-size:15px;line-height:1.25;text-overflow:ellipsis;color-scheme:dark}
.hel-root .hel-pick input{padding-right:0;background:none;font-size:14px}
.hel-root .hel-pick :is(select,input):is(:hover,:focus-visible){border-bottom-color:var(--hel-ink)}
.hel-grow{flex:1 1 0}
.hel-shown{font-size:13.5px;white-space:nowrap;color:var(--hel-ink-4);font-variant-numeric:tabular-nums}
.hel-dates{display:flex;flex-wrap:wrap;gap:10px 24px;margin-top:12px}
/* Covers, and finding a show. Words beside a mark start at 24px; a cover's corners are a fifth of its side. */
.hel-cover{display:grid;place-items:center;flex:none;overflow:hidden;box-sizing:border-box;corner-shape:var(--pm-corner-shape,round);background:#1b1b1c;font-family:Michelangelus,"Iowan Old Style",Georgia,serif;line-height:1;color:var(--hel-ink-2)}
.hel-cover img{display:block;width:100%;height:100%;object-fit:cover}
.hel-findrow{gap:8px;height:44px;border-bottom-color:var(--hel-ink-5)}
.hel-findrow:focus-within{border-bottom-color:var(--hel-ink-3)}
.hel-findline,.hel-bring-how{margin:10px 0 0 24px;font-size:13.5px;line-height:1.45;color:var(--hel-ink-3)}
.hel-findline[role=alert]{color:var(--hel-ink)}
.hel-foundlist{list-style:none;margin:12px 0 0;padding:0}
.hel-found{display:flex;align-items:center;gap:16px;padding:10px 0}
.hel-found-copy{flex:1 1 0;min-width:0}
.hel-found-name,.hel-found-meta{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.hel-found-name{font-size:16.5px;line-height:1.3;color:var(--hel-ink)}
.hel-found-meta{margin-top:2px;font-size:13.5px;line-height:1.35;color:var(--hel-ink-3);font-variant-numeric:tabular-nums}
.hel-found-meta[role=alert]{white-space:normal}
.hel-found-done{color:var(--hel-ink)}
.hel-found>.hel-icon-act{width:36px;height:36px;color:var(--hel-ink-2)}
.hel-root .hel-found>.hel-found-play{border-radius:50%;background:#fff;color:#000}
.hel-root .hel-found>.hel-found-play:is(:hover,:focus-visible):not(:disabled){background:#dcdcdc;color:#000}
.hel-found-play path{fill:currentColor}
.hel-star[aria-pressed=true] path{fill:currentColor}
.hel-bring{margin-top:28px}
.hel-root .hel-bring-act{display:flex;align-items:center;gap:8px;height:28px;margin:0;padding:0;border:0;background:none;font-size:15px;color:var(--hel-ink-soft)}
.hel-bring-act:hover{color:#fff}
.hel-bring .hel-bring-how{margin-top:2px}
.hel-addfeed{margin:16px 0 0;padding:0}
.hel-addrow{display:flex;align-items:center;gap:6px}
.hel-addrow>.hel-act{margin:0 6px}
.hel-addfield{flex:1 1 280px;display:flex;align-items:baseline;min-width:0}
.hel-root .hel-addfield input{flex:1 1 0;min-width:0;height:30px;padding:0;border:0;border-bottom:1px solid var(--hel-rule);border-radius:0;outline:none;background:none;color:var(--hel-ink);font-size:15.5px}
.hel-root .hel-addfield input:focus{border-bottom-color:var(--hel-ink)}
.hel-root .hel-addfield input:disabled{opacity:.6}
.hel-addline{margin:8px 0 0;font-size:14px;line-height:1.45;color:var(--hel-ink-3)}
.hel-addfeed:is([data-step=confirm],[data-step=news],[data-step=error]) .hel-addline{color:var(--hel-ink)}
.hel-addfeed[data-step=confirm] .hel-addline{font-weight:600}
.hel-addoptions{list-style:none;margin:6px 0 0;padding:0}
.hel-addoption{display:flex;flex-direction:column;gap:2px;width:calc(100% + 20px);margin:0 -10px;padding:7px 10px;border:0;border-radius:var(--hel-radius);background:none;text-align:left;color:var(--hel-ink)}
.hel-addoption:hover{background:var(--hel-hover)}
.hel-addoption span{font-size:15.5px}
.hel-addoption small{font-size:12.5px;color:var(--hel-ink-4);overflow-wrap:anywhere}
.hel-month{position:sticky;top:0;z-index:2;display:flex;align-items:baseline;justify-content:space-between;gap:12px;margin:0 -10px;padding:10px 10px 7px;border-bottom:1px solid var(--hel-line);background:var(--hel-bg);font:400 14px/1.2 var(--hel-face);color:var(--hel-ink-3)}
.hel-month-static{position:static}
.hel-month-count{font-size:13px;color:var(--hel-ink-4);font-variant-numeric:tabular-nums}

/* Mark played and Download: over the row's right end on hover or keyboard focus, so
   titles keep the full width the rest of the time. */
@media (hover:none){.hel-ep-more{position:static;transform:none;grid-column:2;margin-top:6px;padding:0;background:none;opacity:1;pointer-events:auto}}
.hel-window{margin:14px 0 4px;text-align:center}
.hel-root .hel-empty{margin:0;padding:22px 0;font-size:14.5px;line-height:1.5;color:var(--hel-ink-3)}
.hel-root .hel-error{margin:12px 0 0;padding:0;border:0;font-size:14px;line-height:1.5;color:var(--hel-ink)}
.hermes-episode-library[data-embedded=true] .hel-now{position:sticky;bottom:0;z-index:3;padding-bottom:10px;background:var(--hel-bg)}
@container (max-width:560px){
.hel-root .hel-show-title{font-size:22px}
}
/* News (this plugin's article reader, the third tab on the Media page). The same
   quiet page as Podcasts: text tabs and borderless filters, line icons for
   actions, hairlines and sticky day headings, no cards; the reading column is text
   on the page background. Boxed things (the More list, images) take the theme's
   squircle corners. */
.hn{min-width:0}
.hn-menu-wrap{position:relative;display:inline-flex}
.hn-menu{position:absolute;top:calc(100% + 6px);right:0;z-index:10;display:flex;flex-direction:column;min-width:200px;padding:5px;border:1px solid var(--hel-edge-strong);border-radius:var(--pm-menu-radius,12px);background:var(--hel-bg);box-shadow:0 12px 32px rgba(0,0,0,.5)}
.hn-menu [role=menuitem]{display:flex;align-items:center;gap:10px;width:100%;height:34px;margin:0;padding:0 10px;border:0;border-radius:var(--pm-menu-item-radius,8px);background:none;color:var(--hel-ink-soft);font:400 14.5px/1 var(--hel-face);text-align:left;white-space:nowrap}
.hn-menu [role=menuitem] svg{flex:none;color:var(--hel-ink-3)}
.hn-menu [role=menuitem]:is(:hover,:focus-visible):not(:disabled){background:var(--hel-hover);color:var(--hel-ink);outline:none}
.hn-menu [role=menuitem]:disabled{opacity:.42;cursor:default}
.hn-menu hr{width:100%;margin:5px 0;border:0;border-top:1px solid var(--hel-line)}
.hn-row{cursor:pointer;outline:none}
.rd .hn-row-title{flex:0 0 auto;max-width:64%;margin:0;overflow:hidden;font:400 15px/20px var(--rd-face);text-overflow:ellipsis;white-space:nowrap;color:var(--rd-ink)}
.rd .hn-row-sum{flex:1 1 0;min-width:0;margin:0 0 0 14px;overflow:hidden;font:400 14.5px/20px var(--rd-read);text-overflow:ellipsis;white-space:nowrap;color:var(--rd-quiet)}
.hn-row[data-read=true] .hn-row-title{color:var(--rd-quiet)}
.hn-row:hover .hn-row-title{color:var(--rd-white)}
.hn-row>.rd-day{width:62px}
.hn-row>.rd-fact:not(.rd-day){margin-right:4px}
.hn-row>.rd-star{margin-left:12px}
.hn-dot{display:block;width:6px;height:6px;border-radius:50%;background:var(--rd-white)}
.hn-row[data-read=true] .hn-dot{visibility:hidden}
/* The newest story not yet read leads the page. */
.hn-lead{position:relative;padding:32px 0 28px;border-bottom:1px solid var(--rd-line);cursor:pointer;outline:none;scroll-margin:12px 0}
.hn-lead:focus-visible{outline:2px solid var(--hel-accent);outline-offset:-2px;border-radius:8px}
.rd .hn-lead .hn-row-title{max-width:56rem;font:400 40px/1.08 var(--rd-read);letter-spacing:-.018em;white-space:normal;overflow-wrap:anywhere;text-wrap:balance;color:var(--rd-white)}
.rd .hn-lead .hn-row-sum{display:-webkit-box;max-width:46rem;margin:12px 0 0;font:400 16.5px/1.5 var(--rd-read);white-space:normal;overflow-wrap:anywhere;color:var(--rd-lead);-webkit-line-clamp:3;-webkit-box-orient:vertical}
.hn-lead>div{display:flex;align-items:center;gap:8px;margin-top:10px;font:400 13.5px/18px var(--rd-face);color:var(--rd-soft)}
.hn-lead[data-read=true] .hn-dot{display:none}
.hn-star[aria-pressed=true] svg{fill:currentColor}
.rd .hel-empty{max-width:46rem;padding:22px 0;font:400 14.5px/1.5 var(--rd-read);color:var(--rd-quiet)}
/* The reading column: about 67 characters of the theme's serif, on the page. The
   measure is in em, not ch: Michelangelus's letters run narrow (about .38em on
   average against a .55em zero), so 67ch would set close to 100 characters. */
.hn-reader{max-width:25.5em;margin:0 auto;padding:0 0 56px;font-size:20px}
.hn-bar{position:sticky;top:-16px;z-index:3;display:flex;align-items:center;gap:2px;margin:0 -8px;padding:10px 8px 8px;border-bottom:1px solid var(--hel-line);background:var(--hel-bg);font-size:15px}
.hel-root .hn-kicker{margin:30px 0 0;font-size:14.5px;line-height:1.3;color:var(--hel-ink-3)}
.hel-root .hn-title{margin:8px 0 0;font:600 31px/1.18 var(--hel-face);color:var(--hel-ink);overflow-wrap:anywhere}
.hel-root .hn-byline{margin:12px 0 0;font-size:14.5px;line-height:1.4;color:var(--hel-ink-4);font-variant-numeric:tabular-nums}
.hel-root .hn-note{margin:22px 0 0;font-size:15px;line-height:1.5;color:var(--hel-ink-3)}
.hel-root .hn-note[data-tone=warn]{color:var(--hel-ink)}
.hn-note .hel-act{font-size:15px}
.hel-root :is(.hn-note,.hn .hel-empty) .hel-act+.hel-act{margin-left:14px}
.hn-body{margin-top:28px;font:400 1em/1.62 var(--hel-face);color:var(--hel-ink);overflow-wrap:break-word}
.hn-summary{margin-top:28px}
.hn-body>:first-child{margin-top:0}
.hn-body :is(p,ul,ol,dl,blockquote,pre,figure,table){margin:0 0 1.05em}
.hn-body :is(h2,h3,h4){margin:1.6em 0 .5em;font-weight:600;line-height:1.25;color:var(--hel-ink)}
.hn-body h2{font-size:1.34em}.hn-body h3{font-size:1.17em}.hn-body h4{font-size:1.04em}
.hn-body :is(ul,ol){padding-left:1.35em}
.hn-body li{margin:.3em 0}
.hn-body dt{font-weight:600}.hn-body dd{margin:0 0 .6em 1.35em}
.hn-body strong{font-weight:600}
.hn-body a{color:var(--hel-ink);text-decoration:underline;text-decoration-color:var(--hel-rule);text-decoration-thickness:1px;text-underline-offset:3px}
.hn-body a:hover{text-decoration-color:var(--hel-ink)}
.hn-body blockquote{margin-left:0;padding:0 0 0 1em;border-left:2px solid var(--hel-edge-strong);color:var(--hel-ink-2)}
.hn-body img{display:block;max-width:100%;height:auto;margin:1.3em auto;border-radius:var(--pm-field-radius,10px)}
.hn-body figure{margin:1.4em 0}
.hn-body figure img{margin:0 auto}
.hn-body figcaption{margin-top:.55em;font-size:14px;line-height:1.45;color:var(--hel-ink-4)}
.hn-body code{font-family:ui-monospace,"SF Mono",Menlo,monospace;font-size:.82em}
.hn-body pre{overflow-x:auto;padding:2px 0 2px 1em;border-left:2px solid var(--hel-edge-strong);line-height:1.5;white-space:pre}
.hn-body pre code{font-size:14px}
.hn-body table{max-width:100%;border-collapse:collapse;font-size:.86em;font-variant-numeric:tabular-nums}
.hn-body caption{padding:0 0 6px;text-align:left;color:var(--hel-ink-4)}
.hn-body :is(th,td){padding:6px 14px 6px 0;border-bottom:1px solid var(--hel-line);text-align:left;vertical-align:top}
.hn-body th{font-weight:600}
.hn-body hr{margin:2em 0;border:0;border-top:1px solid var(--hel-line)}
.hn-body :is(sub,sup){font-size:.72em}
/* Feeds: rename, remove, reorder. */
.hn-feeds{margin:18px 0 0}
.hn-feeds-head{display:inline-flex;align-items:center;gap:6px;margin:-6px -6px -6px 0}
.hn-feed-list{list-style:none;margin:4px 0 0;padding:0}
.hn-feed{display:grid;grid-template-columns:30px minmax(0,1fr) 30px 30px;align-items:center;column-gap:8px;margin:0 -10px;padding:6px 10px;border-radius:var(--hel-radius)}
.hn-feed:hover{background:var(--hel-hover)}
.hn-feed[data-dragging=true]{opacity:.4}
.hn-feed .hn-grip{cursor:grab;color:var(--hel-ink-4)}
.hn-feed-copy{min-width:0}
.hn-feed-name{display:block;overflow:hidden;font-size:15.5px;line-height:1.3;color:var(--hel-ink);text-overflow:ellipsis;white-space:nowrap}
.hn-feed-meta{display:block;margin-top:2px;overflow:hidden;font-size:13px;line-height:1.35;color:var(--hel-ink-4);text-overflow:ellipsis;white-space:nowrap}
.hn-rename-field{display:flex}
.hel-root .hn-rename-field input{height:24px;font-size:15.5px}
@container (max-width:560px){
.hel-root .hn-title{font-size:25px}
.hn-reader{font-size:18.5px}
}
/* A light app theme: News follows it (Podcasts keeps its own look). */
:root:not(.dark) .hel-root:has(> .hn){--hel-news-light:1;--hel-tab-on:#161616;--hel-bg:#ffffff;--hel-line:#e4e4e1;--hel-edge:#dcdcd8;--hel-edge-strong:#cbcbc7;--hel-current:#f1f1ee;--hel-hover:rgba(0,0,0,.045);--hel-ink:#161616;--hel-ink-soft:#242424;--hel-ink-2:#3b3b3b;--hel-ink-3:#555555;--hel-ink-4:#666666;--hel-ink-5:#8a8a8a;--hel-rule:color-mix(in srgb,#161616 30%,transparent)}
:root:not(.dark) .hel-root .hn.rd{--rd-white:#161616;--rd-ink:#161616;--rd-lead:#3b3b3b;--rd-soft:#555555;--rd-quiet:#666666;--rd-line:#e4e4e1}
@container style(--hel-news-light:1){:root:not(.dark) .hel-root.hel-root :is(select,input){color-scheme:light}}
:root:not(.dark) .hel-root:has(> .hn) .hn-menu{box-shadow:0 12px 32px rgba(0,0,0,.12)}
`

function httpsUrl(value) {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null
  } catch { return null }
}

// A playable streaming source from the reviewed Media bridge: the validated
// public HTTPS enclosure itself, or a host-minted authenticated media URL.
// Anything else (data:, file:, credentials, other schemes) is refused.
function streamingSource(value) {
  if (typeof value !== 'string' || value.length > 4096) return null
  try {
    const url = new URL(value)
    if (url.username || url.password) return null
    if (url.protocol === 'https:') return url.href
    if (url.protocol === 'hermes-media:' && url.hostname && url.pathname.length > 1) return url.href
    return null
  } catch { return null }
}

function validStation(value) {
  return value && typeof value.id === 'string' && typeof value.name === 'string' && httpsUrl(value.url)
}

async function fetchJson(url, signal) {
  const response = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]), credentials: 'omit' })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return response.json()
}

let directoryServers = ['https://de1.api.radio-browser.info']
let discovered = false
async function searchStations(text, signal) {
  if (!discovered) {
    try {
      const servers = await fetchJson(`${directoryServers[0]}/json/servers`, signal)
      const hosts = [...new Set(servers.map(server => server.name).filter(name => /^[a-z0-9-]+\.api\.radio-browser\.info$/.test(name)))]
      if (hosts.length) directoryServers = hosts.map(name => `https://${name}`).sort(() => Math.random() - 0.5)
      discovered = true
    } catch (error) {
      if (signal.aborted) throw error
    }
  }
  const params = new URLSearchParams({ name: text, limit: '60', hidebroken: 'true', order: 'votes', reverse: 'true' })
  for (const server of directoryServers.slice(0, 3)) {
    try {
      const rows = await fetchJson(`${server}/json/stations/search?${params}`, signal)
      const seen = new Set()
      return rows.flatMap(row => {
        const url = httpsUrl(row.url_resolved)
        if (!url || !row.stationuuid || !row.name || row.hls || seen.has(url)) return []
        seen.add(url)
        return [{ id: row.stationuuid, name: row.name.trim(), url, provider: 'Radio Browser', description: row.tags?.split(',').slice(0, 2).join(' · ') || '', homepage: httpsUrl(row.homepage) }]
      })
    } catch (error) {
      if (signal.aborted) throw error
    }
  }
  throw new Error('Directory unavailable')
}

function sameStation(a, b) {
  return a.id === b.id || a.url === b.url
}

function uniqueStations(items) {
  const ids = new Set()
  const urls = new Set()
  return items.filter(item => {
    if (ids.has(item.id) || urls.has(item.url)) return false
    ids.add(item.id)
    urls.add(item.url)
    return true
  })
}

// BEGIN MAC MUSIC TRANSPORT
// Only typed IDs/numbers cross this boundary; names are display-only data.
function musicRequest(input) {
  const actions = {
    playlists:['offset'], tracks:['playlistId','offset'], status:[],
    play:['playlistId','trackId','index'], next:['playlistId','trackId','index'], previous:['playlistId','trackId','index'],
    resume:['playlistId','trackId','index'], pause:['trackId'], seek:['playlistId','trackId','index','value'], volume:['playlistId','trackId','index','value']
  }
  if (!input || typeof input !== 'object' || !Object.hasOwn(actions,input.action)) throw Error('Unsupported Music command.')
  const fields=actions[input.action]
  if (Object.keys(input).some(key=>key!=='action'&&!fields.includes(key)) || fields.some(key=>!Object.hasOwn(input,key))) throw Error('Invalid Music command fields.')
  for (const key of fields) {
    const value=input[key]
    if (key.endsWith('Id') && (typeof value!=='string'||! /^[0-9A-F]{16}$/.test(value))) throw Error('Invalid Music ID.')
    if (['index','offset'].includes(key) && (!Number.isSafeInteger(value)||value<0||value>1000000)) throw Error('Invalid Music '+key+'.')
    if (key==='value' && (!Number.isFinite(value)||value<0||value>(input.action==='volume'?100:864000))) throw Error('Invalid Music value.')
  }
  return {...input}
}
function musicScript(input) {
  const r=musicRequest(input),literal=value=>JSON.stringify(value)
  const playlist=r.playlistId?`set selectedPlaylist to first user playlist whose persistent ID is ${literal(r.playlistId)}`:''
  let body
  if(r.action==='playlists'||r.action==='tracks'){
    const collection=r.action==='playlists'?'user playlists':'tracks of selectedPlaylist'
    body=`tell application id "com.apple.Music"
      ${playlist}
      set totalRows to count of ${collection}
      my deadline(startedAt)
      set rowsOut to current application's NSMutableArray's array()
      set lastRow to ${r.offset+8}
      if lastRow > totalRows then set lastRow to totalRows
      if ${r.offset} < totalRows then
        repeat with rowNumber from ${r.offset+1} to lastRow
          if (current date) - startedAt > 12 then error "Music listing timed out. Retry explicitly."
          set rowItem to item rowNumber of ${collection}
          my deadline(startedAt)
          set rowID to persistent ID of rowItem
          my deadline(startedAt)
          set rowName to my clipped(name of rowItem, 96)
          my deadline(startedAt)
          ${r.action==='tracks'?`set rowArtist to my clipped(artist of rowItem, 64)
          my deadline(startedAt)
          set rowDuration to duration of rowItem
          my deadline(startedAt)
          set rowOut to my recordOf({"id", "name", "index", "artist", "duration"}, {rowID, rowName, rowNumber - 1, rowArtist, rowDuration})`:`set rowOut to my recordOf({"id", "name"}, {rowID, rowName})`}
          rowsOut's addObject:rowOut
        end repeat
      end if
    end tell
    set nextOffset to current application's NSNull's |null|()
    if lastRow < totalRows then set nextOffset to lastRow
    set resultOut to my recordOf({"rows", "total", "offset", "next"}, {rowsOut, totalRows, ${r.offset}, nextOffset})`
  }else if(r.action==='status')body='set resultOut to my snapshot(startedAt)'
  else if(r.action==='pause')body=`set beforeOut to my snapshot(startedAt)
    if (beforeOut's objectForKey:"state") as text is not "stopped" then
      if (beforeOut's objectForKey:"trackId") as text is ${literal(r.trackId)} then
        tell application id "com.apple.Music" to pause
      end if
    end if
    set resultOut to my snapshot(startedAt)`
  else{
    let action=''
    if(['play','next','previous'].includes(r.action))action='play (item targetIndex of tracks of selectedPlaylist) once true'
    if(r.action==='resume')action='play'
    if(r.action==='seek')action=`if ${r.value} > duration of (item targetIndex of tracks of selectedPlaylist) then error "Seek is outside this track."
      set player position to ${r.value}`
    if(r.action==='volume')action=`set sound volume to ${Math.round(r.value)}`
    body=`tell application id "com.apple.Music"
      ${playlist}
      my deadline(startedAt)
      set targetIndex to ${r.index+1}
      set trackCount to count of tracks of selectedPlaylist
      my deadline(startedAt)
      if targetIndex > trackCount then error "Playlist changed. Browse it again."
      if persistent ID of (item targetIndex of tracks of selectedPlaylist) is not ${literal(r.trackId)} then error "Playlist changed. Browse it again."
      my deadline(startedAt)
      ${r.action!=='play'?`if persistent ID of current track is not ${literal(r.trackId)} then error "Music changed outside Hermes. Select a track again."`:''}
      my deadline(startedAt)
      ${r.action==='next'?'set targetIndex to targetIndex + 1':r.action==='previous'?'set targetIndex to targetIndex - 1':''}
      if targetIndex < 1 or targetIndex > trackCount then error "End of the selected playlist."
      set targetID to persistent ID of (item targetIndex of tracks of selectedPlaylist)
      my deadline(startedAt)
      ${action}
      my deadline(startedAt)
    end tell
    set resultOut to my snapshot(startedAt)
    resultOut's setObject:${literal(r.playlistId)} forKey:"playlistId"
    resultOut's setObject:(targetIndex - 1) forKey:"index"
    resultOut's setObject:targetID forKey:"targetTrackId"`
  }
  // The native gateway explicitly refuses JXA and interpreter carriers. Keep
  // the literal AppleScript visible to its approval classifier; do not bypass it.
  return `-- hermes-music-request: ${JSON.stringify(r)}
use framework "Foundation"
use scripting additions
on recordOf(keyList, itemList)
  set resultRecord to current application's NSMutableDictionary's dictionary()
  repeat with keyNumber from 1 to count of keyList
    resultRecord's setObject:(item keyNumber of itemList) forKey:(item keyNumber of keyList)
  end repeat
  return resultRecord
end recordOf
on clipped(rawText, limitCount)
  set displayText to rawText as text
  if (count of characters of displayText) > limitCount then set displayText to text 1 thru limitCount of displayText
  return displayText
end clipped
on deadline(startTime)
  if (current date) - startTime > 12 then error "Music command timed out. Inspect Music before retrying."
end deadline
on snapshot(startTime)
  with timeout of 8 seconds
    tell application id "com.apple.Music"
      set playbackState to player state as text
      my deadline(startTime)
      set positionNumber to 0
      set durationNumber to 0
      set currentID to current application's NSNull's |null|()
      set titleText to ""
      set artistText to ""
      set volumeNumber to sound volume
      my deadline(startTime)
      if playbackState is not "stopped" then
        set playingTrack to current track
        my deadline(startTime)
        set currentID to persistent ID of playingTrack
        my deadline(startTime)
        set titleText to my clipped(name of playingTrack, 96)
        my deadline(startTime)
        set artistText to my clipped(artist of playingTrack, 64)
        my deadline(startTime)
        set durationNumber to duration of playingTrack
        my deadline(startTime)
        set positionNumber to player position
        my deadline(startTime)
      end if
    end tell
  end timeout
  return my recordOf({"state", "time", "duration", "trackId", "title", "artist", "volume"}, {playbackState, positionNumber, durationNumber, currentID, titleText, artistText, volumeNumber})
end snapshot
set startedAt to current date
with timeout of 8 seconds
  ${body}
end timeout
set outputData to current application's NSJSONSerialization's dataWithJSONObject:resultOut options:0 |error|:(missing value)
if outputData is missing value then error "Music response could not be encoded."
set outputText to (current application's NSString's alloc()'s initWithData:outputData encoding:4) as text
if (count of characters of outputText) > 3500 then error "Music result exceeded the safe response size."
return outputText`
}
function musicCommand(input) {
  const request=musicRequest(input),quote=value=>"'"+value.replaceAll("'","'\\''")+"'"
  return '/usr/bin/osascript -e '+quote(musicScript(request))
}
// END MAC MUSIC TRANSPORT

// BEGIN MAC MUSIC CONTROLLER
const MUSIC_LEASE='hermes.mac-music.playback.v1'
let musicQueue=Promise.resolve(),musicQueued=0
function musicEnqueue(work) {
  if(musicQueued>=12)return Promise.reject(Error('Music is busy. Wait for the current command.'))
  musicQueued++
  const next=musicQueue.catch(()=>{}).then(()=>navigator.locks?.request?navigator.locks.request('hermes.mac-music.native.v1',work):work())
  musicQueue=next
  return next.finally(()=>musicQueued--)
}
function createMacMusic(ctx,player) {
  const owner=()=>JSON.stringify([host.state.connectionId?.get(),host.state.profile.get()])
  let bound=owner(),epoch=0,disposed=false,route=null,sessionId=null,bare=false
  const saved=()=>{
    const value=ctx.storage.get('music.selection.v1.'+bound,[])
    return Array.isArray(value)?value.filter(p=>p&&/^[0-9A-F]{16}$/.test(p.id)&&typeof p.name==='string').slice(0,128):[]
  }
  const empty=()=>({connected:false,pending:false,playlists:[],nextPlaylist:0,playlistTotal:0,selected:saved(),attached:{},loading:null,browsing:null,tracks:null,now:null,owned:null,error:''})
  const state=atom(empty()),patch=values=>state.set({...state.get(),...values})
  function check(captured=bound,token=epoch){if(disposed||bound!==captured||epoch!==token)throw Error('Music profile or playback selection changed. Try the current selection again.')}
  async function localRoute(){
    if(!/Mac/.test(navigator.platform))throw Error('Music integration requires this Mac and the native Music app.')
    const connection=host.state.connectionId?.get(),profile=host.state.profile.get()
    const connections=await host.connections()
    if(!connection||!connections.some(c=>c.id===connection&&c.kind==='local'))throw Error('Select a verified local Hermes connection; Music never runs on remote machines.')
    const routes=(await host.profileRoutes()).filter(r=>r.connectionId===connection&&r.profile===profile)
    if(routes.length!==1)throw Error('Select one local Hermes profile before connecting Music.')
    const focused=host.state.focusedSessionOwner?.get()
    sessionId=focused?.connectionId===connection&&focused?.profile===profile?host.state.focusedSessionId?.get():null
    return {...routes[0]}
  }
  function message(error){const text=String(error?.message||error).slice(0,600);return /1743|not authorized|automation|permission|timed? out/i.test(text)?text+' Music may require macOS Automation approval (System Settings → Privacy & Security → Automation). Approve the requesting Hermes/helper process yourself, then retry Connect. No sign-in or library changes are performed.':text}
  async function native(input,pinned=route,pinnedSession=sessionId){
    if(!pinned)throw Error('Connect Music first.')
    const command=musicCommand(input)
    let response
    try{
      response=await host.requestProfile(pinned,'shell.exec',{command,...(!bare&&pinnedSession?{session_id:pinnedSession}:{})},25000)
    }catch(error){
      // Retry ONLY a schema rejection, never a timeout/uncertain execution.
      if(!/invalid[ _]params|extra[ _]forbidden|extra inputs/i.test(String(error?.message||error)))throw error
      if(!pinnedSession)throw Error('This gateway needs a local chat session. Open a chat in this profile, then Connect Music again.')
      response=await host.requestProfile(pinned,'shell.exec',{command,...(bare?{session_id:pinnedSession}:{})},25000)
      bare=!bare
    }
    if(response?.code!==0)throw Error(String(response?.stderr||'Native Music command failed or timed out.').slice(0,500))
    let result
    try{if(typeof response.stdout!=='string'||response.stdout.length>3500)throw Error();result=JSON.parse(response.stdout)}catch{throw Error('Music returned an incomplete or redacted response. Nothing was imported; retry explicitly.')}
    if(['tracks','playlists'].includes(input.action)){
      if(!Array.isArray(result?.rows)||result.rows.length>8||!Number.isSafeInteger(result.total)||result.total<0||result.offset!==input.offset||!(result.next===null||Number.isSafeInteger(result.next)&&result.next>input.offset)||result.rows.some(r=>!r||typeof r.id!=='string'||!/^[0-9A-F]{16}$/.test(r.id)||typeof r.name!=='string'||r.name.length>96||input.action==='tracks'&&(!Number.isSafeInteger(r.index)||r.index<0||typeof r.artist!=='string'||!Number.isFinite(r.duration)||r.duration<0)))throw Error('Music returned invalid playlist/track data.')
    }else if(!result||!['playing','paused','stopped','fast forwarding','rewinding'].includes(result.state)||!(result.trackId===null||typeof result.trackId==='string'&&/^[0-9A-F]{16}$/.test(result.trackId))||['time','duration','volume'].some(k=>!Number.isFinite(result[k])||result[k]<0)||typeof result.title!=='string'||typeof result.artist!=='string')throw Error('Music status is unavailable or invalid.')
    if(['play','next','previous','resume','seek','volume'].includes(input.action)&&(!Number.isSafeInteger(result.index)||result.index<0||result.playlistId!==input.playlistId||typeof result.targetTrackId!=='string'||!/^[0-9A-F]{16}$/.test(result.targetTrackId)))throw Error('Music returned an invalid playback target.')
    return result
  }
  function lease(){
    try{const value=JSON.parse(window.localStorage.getItem(MUSIC_LEASE));return value&&typeof value.trackId==='string'&&/^[0-9A-F]{16}$/.test(value.trackId)?value:null}catch{return null}
  }
  async function pauseLease(pinned=route,pinnedSession=sessionId){
    const value=lease();if(!value)return null
    const result=await native({action:'pause',trackId:value.trackId},pinned,pinnedSession)
    if(!['paused','stopped'].includes(result.state))throw Error('Music is still playing or changed outside Hermes. Pause Music manually before starting radio or a podcast.')
    window.localStorage.removeItem(MUSIC_LEASE)
    return result
  }
  async function run(work,{connect=false}={}){
    const captured=bound,token=epoch
    if(state.get().pending)throw Error('Music is busy. Wait for the current command.')
    patch({pending:true,error:''})
    try{return await musicEnqueue(async()=>{check(captured,token);if(!connect&&!state.get().connected)throw Error('Connect Music first.');const result=await work(()=>check(captured,token));check(captured,token);return result})}
    catch(error){if(!disposed&&bound===captured&&epoch===token)patch({error:message(error)});throw error}
    finally{if(!disposed&&bound===captured&&epoch===token)patch({pending:false})}
  }
  async function connect(){const captured=bound,token=epoch;const result=await run(async guard=>{const pinned=await localRoute();guard();route=pinned;const result=await native({action:'playlists',offset:0});guard();patch({connected:true,playlists:result.rows,nextPlaylist:result.next,playlistTotal:result.total});return result},{connect:true});for(const p of state.get().selected){check(captured,token);await browse(p.id)}return result}
  async function morePlaylists(){return run(async guard=>{const offset=state.get().nextPlaylist;if(offset===null)return;const result=await native({action:'playlists',offset});guard();patch({playlists:[...new Map([...state.get().playlists,...result.rows].map(p=>[p.id,p])).values()],nextPlaylist:result.next,playlistTotal:result.total})})}
  async function select(id,enabled){
    if(!state.get().connected||state.get().pending)throw Error('Connect Music and wait before choosing playlists.')
    const p=[...state.get().playlists,...state.get().selected].find(p=>p.id===id)
    if(!p)throw Error('Choose a listed playlist.')
    const selected=state.get().selected.filter(p=>p.id!==id)
    if(enabled){if(selected.length>=128)throw Error('Choose at most 128 playlists.');selected.push({id:p.id,name:p.name})}
    patch({selected,...(!enabled&&state.get().browsing===id?{browsing:null,tracks:null}:{}),...(!enabled&&state.get().owned?.playlistId===id?{owned:null}:{}),error:''})
    ctx.storage.set('music.selection.v1.'+bound,selected)
    if(enabled)return browse(id)
    const attached={...state.get().attached};delete attached[id];patch({attached})
  }
  async function browse(id,refresh=false){
    if(!state.get().selected.some(p=>p.id===id))throw Error('Only explicitly selected playlists can be browsed.')
    const cached=state.get().attached[id];
    if(cached&&!refresh){check();patch({browsing:id,tracks:cached,error:''});return cached}
    const captured=bound,token=epoch;
    return run(async guard=>{
      let offset=0,total=null;const rows=[];
      patch({browsing:id,tracks:null,loading:{id,loaded:0,total:null}});
      try {
        for(;;){
          guard();if(!state.get().selected.some(p=>p.id===id))throw Error('Playlist is no longer selected.');
          const page=await native({action:'tracks',playlistId:id,offset});guard();
          if(total===null)total=page.total;
          const expected=Math.min(8,total-offset),next=offset+page.rows.length;
          if(page.total!==total||expected<0||page.rows.length!==expected||page.rows.some((r,i)=>r.index!==offset+i)||page.next!==(next===total?null:next))throw Error('Playlist changed while adding songs. Refresh songs to retry; the partial list is not complete.');
          rows.push(...page.rows);
          const tracks={rows:[...rows],total,offset:0,next:null,complete:next===total};
          patch({tracks,loading:{id,loaded:rows.length,total}});
          if(page.next===null){patch({attached:{...state.get().attached,[id]:tracks}});return tracks}
          offset=page.next;
        }
      }finally{if(!disposed&&bound===captured&&epoch===token)patch({loading:null})}
    });
  }
  function cancelLoad(){if(state.get().loading){epoch++;patch({pending:false,loading:null,error:'Adding songs cancelled. Use Refresh songs to finish adding this playlist.'})}}
  async function play(row){return run(async guard=>{
    const s=state.get(),playlistId=s.browsing
    if(!s.selected.some(p=>p.id===playlistId)||!s.tracks?.rows.some(t=>t.id===row.id&&t.index===row.index))throw Error('Browse a selected playlist and choose a listed track.')
    const request=musicRequest({action:'play',playlistId,trackId:row.id,index:row.index})
    guard();player.pauseForMusic();player.announceMusic?.()
    // Reserve the typed target before dispatch: an uncertain result must not
    // let a later radio start skip the native pause handshake.
    window.localStorage.setItem(MUSIC_LEASE,JSON.stringify({trackId:row.id,owner:bound}))
    const result=await native(request);guard();patch({now:result,owned:{playlistId,trackId:result.targetTrackId,index:result.index}});return result
  })}
  async function control(action,value){return run(async guard=>{
    const s=state.get(),owned=s.owned
    if(!owned||!s.selected.some(p=>p.id===owned.playlistId))throw Error('Choose a track from a selected playlist first.')
    const request=action==='pause'?{action,trackId:owned.trackId}:{action,...owned,...(['seek','volume'].includes(action)?{value}:{})}
    musicRequest(request)
    if(['resume','next','previous'].includes(action)){player.pauseForMusic();player.announceMusic?.();window.localStorage.setItem(MUSIC_LEASE,JSON.stringify({trackId:owned.trackId,owner:bound}))}
    const result=await native(request);guard()
    if(['resume','next','previous'].includes(action))window.localStorage.setItem(MUSIC_LEASE,JSON.stringify({trackId:result.targetTrackId,owner:bound}))
    if(action==='pause'&&!['paused','stopped'].includes(result.state))throw Error('Music is still playing. Pause Music manually; the current track changed outside Hermes.')
    if(action==='pause')window.localStorage.removeItem(MUSIC_LEASE)
    patch({now:result,owned:{...owned,trackId:result.targetTrackId||owned.trackId,index:result.index??owned.index}});return result
  })}
  async function refresh(){
    if(!state.get().connected||state.get().pending)return state.get().now
    const captured=bound,token=epoch
    try{return await run(async guard=>{const result=await native({action:'status'});guard();patch({now:result});return result})}
    catch(error){if(!disposed&&bound===captured&&epoch===token)patch({connected:false,now:null});throw error}
  }
  async function beforeAudio(){
    // Also fences a queued Music start before the explicit radio/episode start.
    return musicEnqueue(async()=>{
      const value=lease();if(!value)return
      const captured=bound,token=epoch,pinned=route||await localRoute();check(captured,token)
      const result=await pauseLease(pinned);check(captured,token)
      if(result)patch({now:result})
    }).catch(error=>{if(!disposed)patch({error:message(error)});throw error})
  }
  ctx.onDispose(()=>{disposed=true;epoch++})
  return {state,connect,morePlaylists,select,browse,cancelLoad,play,control,refresh,beforeAudio}
}
// END MAC MUSIC CONTROLLER

function createPlayer(ctx) {
  const saved = ctx.storage.get('local.favorites', [])
  const favorites = atom(uniqueStations(Array.isArray(saved) ? saved.filter(validStation) : []))
  const previous = ctx.storage.get('local.station', null)
  const station = atom(validStation(previous) ? previous : PRESETS[0])
  const storedVolume = ctx.storage.get('local.volume', 25)
  const volume = atom(Number.isFinite(storedVolume) ? Math.max(0, Math.min(100, storedVolume)) : 25)
  const status = atom('paused')
  const meterMode = atom('levels')
  const plainStreams = new Set()

  const open = atom(false)
  const feeds = createFeedStore(ctx)
  const news = createNewsStore(ctx)
  // Hermes's own sound stops for music that is about to play; if nothing plays, nothing changes.
  const songs = createSongDesk()
  const playlists = createPlaylistStore(ctx, { desk: songs, pauseForMusic: () => { if (audio && !audio.paused || status.get() === 'connecting') pauseForMusic() }, owner: () => owner(), play: detail => playEpisode(detail), now: () => episode.get()?.id })
  // Which library tab a caller asked for (Workspace sidebar: Radio / Podcasts / Music).
  const libraryTab = atom('stations')
  // The playlist or the show the side view stands open on, {tab, id}: a new object each time one is asked for, null for all of them.
  const sideList = atom(null)
  const episode = atom(null)
  const position = atom({ time: 0, duration: 0 })
  // How loud a sound is along its length, 0 to 1: null for what cannot be measured whole, [] while it is being measured.
  let lastPersistAt=0
  // Sounds of the sites in Artifacts (workbench, site-audio.mjs): an id that starts with `site:`. Their places are kept here,
  // not in the podcast library, and whoever started one is told how it goes.
  const SOUND_REPORT='hermes:site-sound:v1',isSound=id=>typeof id==='string'&&id.startsWith('site:'),isSong=id=>typeof id==='string'&&id.startsWith('song:')
  const soundPlaces=()=>{const kept=ctx.storage.get('site.places',null);return kept&&typeof kept==='object'&&!Array.isArray(kept)?kept:{}}
  function keepSoundPlace(id,time,duration,completed){
    const {[id]:_,...rest}=soundPlaces()
    feeds.keepHeard(id,completed?duration:time>=1?0:null)
    // Heard to the end, or hardly begun: next time it starts at the start.
    if(!completed&&time>=1&&time<duration-1)rest[id]={time,duration,at:Date.now()}
    ctx.storage.set('site.places',Object.fromEntries(Object.entries(rest).sort((a,b)=>(b[1]?.at||0)-(a[1]?.at||0)).slice(0,100)))
    feeds.touch()
  }
  function soundNow(id){
    if(episode.get()?.id===id&&audio){const now=status.get();return {id,state:['playing','paused','connecting','ended','error'].includes(now)?now:'paused',time:position.get().time,duration:position.get().duration}}
    const kept=soundPlaces()[id];return {id,state:'idle',time:Number(kept?.time)||0,duration:Number(kept?.duration)||0}
  }
  let soundTold=null
  function reportSound(){
    const id=isSound(episode.get()?.id)?episode.get().id:null,was=soundTold
    soundTold=id
    for(const one of new Set([was,id]))if(one)window.dispatchEvent(new CustomEvent(SOUND_REPORT,{detail:{version:1,...soundNow(one)}}))
  }
  for(const store of [episode,position,status])ctx.onDispose(store.listen(reportSound))
  // One song's preview after another, as a playlist goes.
  ctx.onDispose(status.listen(now=>{if(now==='ended'&&isSong(episode.get()?.id)&&!episode.get().whole)void playlists.next(episode.get().id)}))
  function sound(detail){
    const mine=episode.get()?.id===detail.id&&audio,to=Number.isFinite(detail.at)?detail.at:null
    if(mine&&(detail.do==='seek'||detail.do==='play')&&to!==null)seek(to)
    if(mine&&(detail.do==='play'&&audio.paused&&status.get()!=='connecting'||detail.do==='pause'&&!audio.paused))toggle()
    else if(mine&&detail.do==='pause'&&status.get()==='connecting')stop()
    return {ok:true,...soundNow(detail.id)}
  }
  function persistProgress(force=false,completed=false){
    const e=episode.get();if(!e||!audio||!Number.isFinite(audio.duration)||audio.duration<=0)return
    if(!force&&Date.now()-lastPersistAt<5000)return
    lastPersistAt=Date.now()
    if(isSong(e.id))return
    if(isSound(e.id)){keepSoundPlace(e.id,audio.currentTime||0,audio.duration,completed||audio.ended);return}
    if(e.id.startsWith('pmf:')){feeds.saveProgress(e.owner,e.id,{time:audio.currentTime||0,duration:audio.duration,completed:completed||audio.ended});return}
    window.dispatchEvent(new CustomEvent('hermes:rss-library:v1',{detail:{version:1,kind:'progress',owner:e.owner,id:e.id,time:audio.currentTime||0,duration:audio.duration,completed:completed||audio.ended}}))
  }
  ctx.addEventListener(window,'beforeunload',()=>{persistProgress(true);if(audio instanceof SongSound)audio.pause()})
  let episodeUrl = null
  let pictureUrl = null
  let audio = null
  let audioContext = null
  let source = null
  let analyser = null
  let output = null
  const waveformData = new Float32Array(2048)
  let generation = 0
  let playGeneration = -1
  let timeout = null
  let disposed = false
  let lastVolume = volume.get() || 25
  const bus = new BroadcastChannel('hermes:radio:playback')
  const windowId = randomUuid()
  let suspendedForMusic = false
  let toggleAttempt = 0
  function pauseForMusic() {
    suspendedForMusic = true
    toggleAttempt++
    persistProgress(true)
    clearTimeout(timeout)
    if (audio) audio.pause()
    status.set('paused')
  }
  const music = createMacMusic(ctx, { pauseForMusic, announceMusic: () => bus.postMessage({ type: 'play', sender: windowId }) })

  function stop(nextStatus = 'paused') {
    persistProgress(true)
    generation++
    clearTimeout(timeout)
    source?.disconnect()
    analyser?.disconnect()
    output?.disconnect()
    output = null
    source = null
    analyser = null
    if (audioContext?.state === 'running') void audioContext.suspend()
    if (audio) {
      audio.pause()
      audio.removeAttribute('src')
      audio.load()
      audio.remove()
      audio = null
    }
    if (episodeUrl) URL.revokeObjectURL(episodeUrl)
    episodeUrl = null
    episode.set(null)
    if (pictureUrl) URL.revokeObjectURL(pictureUrl)
    pictureUrl = null
    position.set({ time: 0, duration: 0 })
    status.set(nextStatus)
  }

  async function play(next = station.get(), analyse = true) {
    if (disposed || !validStation(next)) return
    stop()
    const token = generation
    suspendedForMusic = false
    station.set(next)
    ctx.storage.set('local.station', next)
    status.set('connecting')
    try { await music.beforeAudio() } catch { if (token === generation) status.set('error'); return }
    if (disposed || token !== generation || suspendedForMusic) return
    bus.postMessage({ type: 'play', sender: windowId })
    const element = new Audio()
    audio = element
    element.dataset.hermesRadioAudio = 'true'
    element.hidden = true
    element.preload = 'none'
    // Try real analysis for every station, not a host allowlist. If CORS or
    // the audio graph fails, retry once with ordinary media playback.
    const metered = analyse && !plainStreams.has(next.url)
    meterMode.set(metered ? 'levels' : 'activity')
    if (metered) element.crossOrigin = 'anonymous'
    element.volume = metered ? 1 : volume.get() / 100
    document.body.append(element)
    const current = () => !disposed && token === generation
    const fail = () => {
      if (!current()) return
      if (metered) {
        plainStreams.add(next.url)
        void play(next, false)
      } else stop('error')
    }
    element.addEventListener('playing', () => {
      if (current()) { clearTimeout(timeout); playGeneration = token; status.set('live') }
    })
    // Browser/media controls can pause the element outside our buttons.
    // Reflect that state instead of showing a frozen trace as live playback.
    // Non-destructive: an external controller (macOS media keys, a dictation
    // tool pausing audio to listen) may resume the same element afterwards,
    // so the stream must survive. The plugin's own Pause control stays
    // destructive — toggle() advances the generation first, so the pause
    // event it triggers fails the current() guard and still runs stop().
    element.addEventListener('pause', () => {
      if (current() && element.paused && !element.ended) status.set('paused')
    })
    element.addEventListener('waiting', () => {
      if (current()) { status.set('connecting'); clearTimeout(timeout); timeout = setTimeout(fail, 15000) }
    })
    element.addEventListener('error', fail)
    element.addEventListener('ended', fail)
    timeout = setTimeout(fail, 15000)
    element.src = next.url
    try {
      if (metered) {
        audioContext ??= new AudioContext()
        analyser = audioContext.createAnalyser()
        analyser.fftSize = waveformData.length
        source = audioContext.createMediaElementSource(element)
        output = audioContext.createGain()
        output.gain.value = volume.get() / 100
        source.connect(analyser)
        analyser.connect(output)
        output.connect(audioContext.destination)
        await audioContext.resume()
        if (!current()) return
      }
      if (suspendedForMusic || !current()) return
      await element.play()
    } catch { fail() }
  }

  function toggle() {
    const attempt = ++toggleAttempt
    suspendedForMusic = false
    if (episode.get() && audio) {
      if (!audio.paused) { clearTimeout(timeout); audio.pause(); status.set('paused') }
      else {
        const token = generation, element = audio
        status.set('connecting')
        // After a failure the source is read again, and goes on from its place.
        if (element.error) { const at = position.get().time; element.addEventListener('loadedmetadata', () => { if (at > 0) element.currentTime = at }, { once: true }); element.load() }
        void music.beforeAudio().then(() => { if (!disposed && attempt === toggleAttempt && token === generation && audio === element) return element.play() }).catch(() => { if (attempt === toggleAttempt && token === generation) status.set('error') })
      }
      return
    }
    if (status.get() === 'live' || status.get() === 'connecting') stop()
    else {
      const token = generation
      void music.beforeAudio().then(() => {
        if (!disposed && attempt === toggleAttempt && token === generation && !suspendedForMusic && !resume()) void play()
      }).catch(() => { if (attempt === toggleAttempt && token === generation) status.set('error') })
    }
  }

  // Dictation tools (Fluid Voice) pause the stream to hear the microphone,
  // then deliver the transcript as a paste-like insertion into the focused
  // field. No media-session resume event ever follows, so the only
  // renderer-visible "dictation is done" signal is the text itself arriving
  // in the composer. On that signal the plugin resumes the preserved stream.
  // Never resumed on window focus — that would override an intentional pause.
  // Returns false when the stream is not intact (fresh start, the plugin's
  // own destructive Pause, a stop from another window), so callers can fall
  // back to a full reconnect.
  function resume() {
    // An intentional podcast pause must never be undone by composer paste.
    if (episode.get() || suspendedForMusic) return false
    if (disposed || !audio || generation !== playGeneration || status.get() !== 'paused') return false
    const token = generation
    status.set('connecting')
    void audio
      .play()
      .then(() => {
        if (!disposed && token === generation) { clearTimeout(timeout); status.set('live') }
      })
      .catch(() => {
        if (!disposed && token === generation) stop('error')
      })
    return true
  }

  function next() {
    if (episode.get()) { stop(); return }
    step(1)
  }
  function step(by) {
    const queue = uniqueStations([...favorites.get(), ...PRESETS, station.get()])
    const index = queue.findIndex(item => sameStation(item, station.get()))
    void play(queue[(index + by + queue.length) % queue.length])
  }

  // The song before or after, among whole ones.
  function skip(by) { if (audio instanceof SongSound) audio.skip(by) }

  function setVolume(value) {
    const nextVolume = Math.max(0, Math.min(100, value))
    volume.set(nextVolume)
    if (output) output.gain.value = nextVolume / 100
    else if (audio) audio.volume = nextVolume / 100
    ctx.storage.set('local.volume', nextVolume)
  }

  function mute() {
    if (volume.get()) { lastVolume = volume.get(); setVolume(0) }
    else setVolume(lastVolume)
  }

  function favorite(item) {
    const current = favorites.get()
    const nextFavorites = current.some(value => sameStation(value, item)) ? current.filter(value => !sameStation(value, item)) : [...current, item]
    favorites.set(nextFavorites)
    ctx.storage.set('local.favorites', nextFavorites)
  }

  bus.onmessage = event => {
    if (event.data?.type === 'play' && event.data.sender !== windowId) stop('elsewhere')
  }

  // Dictation completion: Fluid Voice delivers the transcript as a paste into
  // the focused editable field (its Electron delivery path is a guarded ⌘V,
  // a real DOM paste event). resume() no-ops unless the stream was paused
  // externally and is still intact, so ordinary pastes while stopped, errored
  // or intentionally paused (the plugin's own Pause is destructive) do nothing.
  const onTextInserted = event => {
    const target = event.target
    const editable = target instanceof HTMLTextAreaElement
      || target instanceof HTMLInputElement
      || (target instanceof HTMLElement && target.isContentEditable)
    if (editable) void resume()
  }
  document.addEventListener('paste', onTextInserted)
  function owner() { return JSON.stringify([host.state.connectionId?.get() || 'local', host.state.profile.get()]) }
  function seek(value) {
    if (!episode.get() || !audio || !Number.isFinite(value) || !Number.isFinite(audio.duration)) return
    audio.currentTime = Math.max(0, Math.min(audio.duration, value))
    position.set({ time: audio.currentTime, duration: audio.duration })
    persistProgress(true)
  }
  function mountVideo(container) {
    const element = audio
    if (!container || element?.tagName !== 'VIDEO') return () => {}
    element.hidden = false
    element.style.width = '100%'
    element.style.maxHeight = '180px'
    container.append(element)
    return () => { if (audio === element) { element.hidden = true; document.body.append(element) } }
  }
  function playEpisode(detail) {
    if (disposed || detail.owner !== owner() || typeof detail.title !== 'string' || typeof detail.id !== 'string' || !/^(audio|video)\//.test(detail.mediaType || '')) return false
    const blob = detail.blob instanceof Blob && detail.blob.size > 0 && detail.blob.size <= 512 * 1024 * 1024 ? detail.blob : null
    // The reviewed Media bridge hands over a host-resolved source; the older
    // bridge only ever handed over a Blob. Both stay supported.
    const direct = streamingSource(detail.src) || streamingSource(detail.streamUrl)
    const sound = detail.sound instanceof SongSound ? detail.sound : null
    if (!blob && !direct && !sound) return false
    stop()
    const token = generation
    lastPersistAt = 0
    suspendedForMusic = false
    const picture = detail.picture
    if (picture instanceof Blob && picture.size > 0 && picture.size <= 4 * 1024 * 1024 && /^image\/(png|jpeg|webp)$/.test(picture.type)) pictureUrl = URL.createObjectURL(picture)
    episode.set({ id: detail.id, show: typeof detail.show === 'string' ? detail.show.slice(0, 300) : feeds.siteOf(detail.id), picture: pictureUrl, title: detail.title.slice(0, 1000), source: httpsUrl(detail.source) || (direct && /^https:/i.test(direct) ? direct : null), owner: detail.owner, mediaType: detail.mediaType, whole: Boolean(sound) })
    meterMode.set(sound ? 'levels' : 'activity')
    bus.postMessage({ type: 'play', sender: windowId })
    // Starting playback never opens the library: a slow episode may start after
    // the user has closed it. Media-page playback still closes the popover.
    if (detail.presentation === 'media') open.set(false)
    const resumeAt = Number.isFinite(detail.resumeAt) && detail.resumeAt > 0 ? detail.resumeAt : 0
    // One mounted player. A Blob is our own same-origin bytes, so it can feed
    // the analyser. A publisher's source is asked for in the way that lets it be
    // measured, as the radio does; one whose server refuses that is read again as
    // ordinary playback from the same place, with the activity meter, and its
    // server is not asked again.
    const site = !blob && !sound ? new URL(direct).origin : '', metered = Boolean(site) && !detail.mediaType.startsWith('video/') && !plainStreams.has(site)
    const plainly = () => { plainStreams.add(site); void playEpisode({ ...detail, presentation: undefined, resumeAt: position.get().time || detail.resumeAt }) }
    const current = () => !disposed && generation === token
    const element = sound || document.createElement(detail.mediaType.startsWith('video/') ? 'video' : 'audio')
    audio = element
    // The other player goes to the next song by itself.
    if (sound) sound.onsong = id => { const next = current() && detail.about?.(id); if (next) episode.set({ ...episode.get(), ...next }) }
    if (sound) sound.onblind = () => { if (current()) meterMode.set('activity') }
    else if (blob) {
      episodeUrl = URL.createObjectURL(blob)
      element.src = episodeUrl
    } else { if (metered) element.crossOrigin = 'anonymous'; element.src = direct }
    element.dataset.hermesPodcastMedia = 'true'
    element.preload = 'metadata'
    element.volume = blob || metered ? 1 : volume.get() / 100
    element.hidden = true
    if (!sound) document.body.append(element)
    const update = () => { if (current()) {position.set({ time: element.currentTime || 0, duration: Number.isFinite(element.duration) ? element.duration : 0 });persistProgress()} }
    element.addEventListener('loadedmetadata',()=>{if(!current())return;if(resumeAt > 0 && resumeAt < element.duration-1)element.currentTime=resumeAt;update();persistProgress(true)})
    element.addEventListener('durationchange', update)
    element.addEventListener('timeupdate', update)
    element.addEventListener('seeked', update)
    element.addEventListener('playing', () => { if (current()) { clearTimeout(timeout); status.set('playing') } })
    // One that failed is paused as well; it stays failed.
    element.addEventListener('pause', () => { if (current() && !element.ended && !element.error) { clearTimeout(timeout); status.set('paused');persistProgress(true) } })
    element.addEventListener('ended', () => { if (current()) { clearTimeout(timeout); update(); status.set('ended');persistProgress(true,true) } })
    element.addEventListener('error', () => { if (current()) { clearTimeout(timeout); if (metered && !plainStreams.has(site)) plainly(); else status.set('error') } })
    status.set('connecting')
    timeout = setTimeout(() => { if (current()) { if (metered) return plainly(); element.pause(); status.set('error') } }, sound ? 50000 : 15000)
    void (async()=>{
      await music.beforeAudio();if(!current()||suspendedForMusic)return
      if (blob || metered) try{
        audioContext??=new AudioContext();await audioContext.resume();if(!current())return
        if(audioContext.state!=='running')throw Error('Audio analysis unavailable')
        source=audioContext.createMediaElementSource(element);analyser=audioContext.createAnalyser();analyser.fftSize=waveformData.length;output=audioContext.createGain();output.gain.value=volume.get()/100
        source.connect(analyser);analyser.connect(output);output.connect(audioContext.destination);element.volume=1;meterMode.set('levels')
      }catch{if(source&&audioContext?.state==='running'){source.disconnect();source.connect(audioContext.destination)}output=null;element.volume=volume.get()/100;meterMode.set('activity')}
      if(current()&&!suspendedForMusic&&status.get()!=='error')await element.play()
    })().catch(()=>{if(current()){clearTimeout(timeout);status.set('error')}})
    return true
  }
  // This is a NEW, versioned same-renderer candidate protocol. The existing
  // BroadcastChannel remains playback arbitration only, never a media API.
  ctx.addEventListener(window, 'hermes:rss-radio:v1', event => {
    const detail = event.detail
    if (detail?.version !== 1 || typeof detail.respond !== 'function') return
    if (detail.kind === 'available') detail.respond({ ok: !disposed, token: windowId+':'+generation })
    // The right-sidebar Library link is a sidebar affordance: it opens the
    // RadioBar popover in place and answers the caller. It must not open the
    // Media route, which would navigate away from the current page.
    // News lives on the Media page only (a reading column does not fit the popover).
    else if (detail.kind === 'library') { if (['stations', 'episodes', 'music'].includes(detail.tab)) libraryTab.set(detail.tab); if (detail.tab === 'news') { host.navigate('/media?tab=podcasts&view=news'); detail.respond({ ok: true }); return } open.set(true); detail.respond({ ok: true }) }
    else if (detail.kind === 'sound') detail.respond(isSound(detail.id) ? sound(detail) : { ok: false, error: 'Not a site sound.' })
    else if (detail.kind === 'episode') detail.respond({ ok: playEpisode(detail), error: 'Invalid episode or profile changed.' })
  })
  function waveform(columns) {
    if (audio instanceof SongSound) return status.get() === 'playing' && audio.picture(columns) || Array(columns).fill(0)
    if (!analyser || !['live','playing'].includes(status.get())) return Array(columns).fill(0)
    analyser.getFloatTimeDomainData(waveformData)
    // Bar envelope, not a bipolar trace: each column reports the peak magnitude
    // in its slice so the meter can anchor to a flat base. Rising-edge trigger
    // keeps the pattern stable horizontally; fixed display gain with soft
    // saturation makes speech legible without normalizing noise or inventing levels.
    const span = Math.floor(audioContext.sampleRate * .004)
    let start = 0
    for (let i = 1; i < waveformData.length - span; i++) {
      if (waveformData[i - 1] < 0 && waveformData[i] >= 0) { start = i; break }
    }
    return Array.from({ length: columns }, (_, x) => {
      const from = start + Math.floor(x * span / columns)
      const to = start + Math.floor((x + 1) * span / columns)
      let peak = 0
      for (let i = from; i < to; i++) { const value = Math.abs(waveformData[i]); if (value > peak) peak = value }
      return Math.tanh(peak * 4)
    })
  }

  ctx.onDispose(() => {
    disposed = true
    document.removeEventListener('paste', onTextInserted)
    stop()
    bus.close()
    if (audioContext) void audioContext.close()
  })
  return { station, favorites, volume, status, meterMode, open, libraryTab, sideList, episode, position, seek, mountVideo, playEpisode, play, stop, toggle, next, step, skip, songs, setVolume, mute, favorite, waveform, music, playlists, feeds, news }
}

function NextArrow() {
  return jsxs('span', { className: 'hermes-radio-next', 'aria-hidden': true, children: [
    jsx(icons.Play, { style: { width: 7, height: 12, flexShrink: 0 }, fill: 'currentColor' }),
    jsx(icons.Play, { style: { width: 7, height: 12, flexShrink: 0, marginLeft: -2 }, fill: 'currentColor' })
  ] })
}

function SmallAction({ label, icon, onClick, size = 'micro', pressed, className, busy = false }) {
  return jsx(Tip, { label, children: jsx(Button, {
    variant: 'ghost', size, className: `hermes-radio-action ${className ?? ''}`, 'aria-label': label, 'aria-pressed': pressed, onClick,
    children: jsx('span', { className: 'hermes-radio-action-icon', children: busy ? jsx(GlyphSpinner, { ariaLabel: label }) : jsx(icon, {}) })
  }) })
}

function trackCredit(source) {
  const raw = typeof source?.title === 'string' ? source.title.trim() : ''
  const explicit = source?.artist || source?.metadata?.artist
  const parts = raw.match(/^(.+?)\s[-–—]\s(.+)$/)
  const artist = typeof explicit === 'string' ? explicit.trim() : parts?.[1].trim() || ''
  // Only separate an explicit artist prefix when it actually matches.
  const title = parts && parts[1].trim() === artist ? parts[2].trim() : raw
  return { artist: raw ? artist : '', title }
}

async function artistRequest(path, signal, ctx) {
  // The lock and persisted timestamp pace lookups across desktop windows.
  return navigator.locks.request('hermes:radio:artist-lookup', { signal }, async () => {
    const delay = Math.max(0, 1100 - (Date.now() - ctx.storage.get('local.artistRequestAt', 0)))
    if (delay) await new Promise(resolve => setTimeout(resolve, delay))
    signal.throwIfAborted()
    ctx.storage.set('local.artistRequestAt', Date.now())
    const response = await fetch(`https://musicbrainz.org/ws/2/${path}`, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]), credentials: 'omit',
      headers: { 'User-Agent': 'HermesRadio/1.0 (https://github.com/NousResearch/hermes-agent)' }
    })
    if (!response.ok) throw new Error(`Artist lookup: HTTP ${response.status}`)
    return response.json()
  })
}

function artistProfile(relations) {
  const links = (relations ?? []).filter(item => !item.ended).flatMap(item => {
    const href = httpsUrl(item.url?.resource)
    if (!href) return []
    const url = new URL(href)
    if (url.hostname === 'open.spotify.com' && /^\/artist\/[a-zA-Z0-9]{22}\/?$/.test(url.pathname)) return [{ href, rank: 0 }]
    if (item.type === 'bandcamp' && /^[^.]+\.bandcamp\.com$/.test(url.hostname) && url.pathname === '/') return [{ href, rank: 1 }]
    if (item.type === 'official homepage' && !['open.spotify.com', 'bandcamp.com'].includes(url.hostname)) return [{ href, rank: 2 }]
    return []
  })
  return links.sort((a, b) => a.rank - b.rank)[0]?.href ?? null
}

function normalizedArtist(name) {
  return name.normalize('NFKC').trim().toLowerCase()
}

async function resolveArtist(artist, signal, ctx) {
  // Apple's public artist search supplies direct profile URLs without API keys.
  // Prefer it over a slow/unavailable MusicBrainz lookup; never use song results.
  const params = new URLSearchParams({ term: artist, entity: 'musicArtist', limit: '10' })
  try {
    const result = await fetchJson(`https://itunes.apple.com/search?${params}`, signal)
    const matches = (result.results ?? []).filter(item => item.wrapperType === 'artist' && normalizedArtist(item.artistName) === normalizedArtist(artist))
    if (matches.length > 1) return null
    if (matches.length === 1) {
      const href = httpsUrl(matches[0].artistLinkUrl)
      if (href) {
        const url = new URL(href)
        if (url.hostname === 'music.apple.com' && /^\/[a-z]{2}\/artist\/[^/]+\/\d+$/.test(url.pathname)) {
          url.search = ''
          return url.href
        }
      }
    }
  } catch (error) {
    if (signal.aborted) throw error
  }
  return resolveMusicBrainzArtist(artist, signal, ctx)
}

async function resolveMusicBrainzArtist(artist, signal, ctx) {
  const escaped = artist.replace(/[+\-!(){}\[\]^"~*?:\\/&|]/g, '\\$&')
  const params = new URLSearchParams({ query: `artist:"${escaped}"`, fmt: 'json', limit: '5' })
  const result = await artistRequest(`artist/?${params}`, signal, ctx)
  const matches = (result.artists ?? []).filter(item => normalizedArtist(item.name) === normalizedArtist(artist))
  // Never turn the top fuzzy match or an ambiguous artist name into a credit.
  if (matches.length !== 1 || matches[0].score !== 100 || result.artists.length === 5) return null
  const id = matches[0].id
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)) return null
  const profile = await artistRequest(`artist/${id}?inc=url-rels&fmt=json`, signal, ctx)
  return artistProfile(profile.relations)
}

// The song a station says it is playing, where it says so, and its artist's page.
function useOnAir(player, ctx) {
  const station = useValue(player.station), status = useValue(player.status), episode = useValue(player.episode)
  const stream = new URL(station.url), live = status === 'live' && !episode
  const endpoint = { 'stream.nightride.fm': `${NIGHTRIDE}status-json.xsl`, 'media01.gamingnow.net': 'https://media01.gamingnow.net:8010/status-json.xsl' }[stream.hostname]
  const metadata = useQuery({
    queryKey: [ID, 'metadata', endpoint], queryFn: ({ signal }) => fetchJson(endpoint, signal),
    enabled: live && Boolean(endpoint), staleTime: 20000, refetchInterval: live ? 25000 : false, retry: 1
  })
  const sources = metadata.data?.icestats?.source
  const source = live ? (Array.isArray(sources) ? sources : sources ? [sources] : []).find(item => item.listenurl?.endsWith(stream.pathname)) : null
  const credit = trackCredit(typeof source?.title === 'string' && source.title ? source : null)
  const artist = useQuery({
    queryKey: [ID, 'artist-profile', credit.artist], queryFn: ({ signal }) => resolveArtist(credit.artist, signal, ctx),
    enabled: Boolean(credit.artist), staleTime: 86400000, gcTime: 86400000, retry: 1, retryDelay: 3000, refetchOnWindowFocus: false
  })
  return { ...credit, url: credit.artist ? artist.data : null }
}

// Inline line glyphs for the library view, so it never depends on which icons
// the host SDK happens to export.
const GLYPHS = {
  search: 'M4 11a7 7 0 1 0 14 0a7 7 0 1 0-14 0M20 20l-3.5-3.5'
}
function Glyph({ d, size = 12, width = 2, label }) {
  return jsx('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: width, strokeLinecap: 'round', strokeLinejoin: 'round',
    role: label ? 'img' : undefined, 'aria-label': label, 'aria-hidden': label ? undefined : true, children: jsx('path', { d }) })
}

// Filled portion of a styled range input, as a CSS custom property.
function rangeFill(value, max) {
  const ratio = max > 0 ? Math.max(0, Math.min(1, (Number(value) || 0) / max)) : 0
  return { '--hel-fill': `${ratio * 100}%` }
}

// The short line under a station name. Presets use their localized copy; the
// provider prefix is dropped because the group header already names it.
function stationBlurb(station, t) {
  const key = `${station.id}Description`
  const raw = PRESETS.some(item => item.id === station.id) && Object.hasOwn(EN, key) ? t(key) : station.description
  if (typeof raw !== 'string') return ''
  const provider = typeof station.provider === 'string' ? station.provider : ''
  const text = provider && raw.startsWith(`${provider} · `) ? raw.slice(provider.length + 3) : raw
  return text.split(' · ').join(', ').trim()
}

// What is looked for among the stations: the starred ones and the presets at once, Radio Browser a moment later.
function useStationSearch(player, podcasts) {
  const favorites = useValue(player.favorites)
  const [search, setSearch] = useState(''), [query, setQuery] = useState('')
  const text = search.trim(), low = text.toLowerCase()
  useEffect(() => {
    const timer = setTimeout(() => setQuery(text), 350)
    return () => clearTimeout(timer)
  }, [text])
  const shows = podcasts.filter(p => p.title.toLowerCase().includes(low))
  const result = useQuery({
    queryKey: [ID, 'search', query], queryFn: ({ signal }) => searchStations(query, signal),
    enabled: query.length >= 2 && text === query && !shows.length, staleTime: 300000, retry: false
  })
  const local = uniqueStations([...favorites, ...PRESETS]).filter(item => [item.name, item.description, item.provider].some(value => value?.toLowerCase().includes(low)))
  const remote = text.length >= 2 && query === text ? result.data ?? [] : []
  return { search, setSearch, text, shows, results: uniqueStations([...local, ...remote]),
    pending: text.length >= 2 && (text !== query || result.isFetching), failed: text.length >= 2 && query === text && result.isError,
    starred: item => favorites.some(value => sameStation(value, item)) }
}

// Radio. An episode or a site's sound may be what is playing: the station then rests, and is started again.
function RadioRow({ station, player, starred, onStar }) {
  const t = usePluginI18n(ID)
  const chosen = sameStation(useValue(player.station), station), episode = useValue(player.episode), status = useValue(player.status)
  const on = chosen && !episode, live = on && status === 'live', connecting = on && status === 'connecting', failed = on && status === 'error'
  const blurb = stationBlurb(station, t)
  return jsxs('li', { className: 'rd-row', 'data-on': live || connecting, 'data-station-id': station.id, children: [
    jsxs('button', { type: 'button', className: 'rd-open', 'aria-label': `${t(failed ? 'retry' : live || connecting ? 'pause' : 'play')}: ${station.name}`, 'aria-current': on ? 'true' : undefined, title: failed ? t('streamError') : undefined,
      onClick: () => on ? player.toggle() : void player.play(station), children: [
        jsx('span', { className: 'rd-mark', children: connecting ? jsx(GlyphSpinner, { ariaLabel: t('connecting') }) : jsx(RadioSign, { d: live ? 'pause' : 'play' }) }),
        jsx('b', { children: station.name }),
        blurb && jsx('span', { children: blurb })
      ] }),
    jsx('span', { className: 'rd-fact', children: live ? t('playing') : connecting ? t('connecting') : failed ? t('error') : station.provider || t('radio') }),
    jsx(IconAction, { icon: 'star', className: 'hel-star rd-star', 'aria-pressed': starred, label: `${t(starred ? 'unsave' : 'save')}: ${station.name}`, onClick: () => onStar(station) })
  ] })
}
const RADIO_SIGNS = { play: 'M7 4.5v15L19 12z', pause: 'M7 5h3.2v14H7zM13.8 5H17v14h-3.2z' }
const RadioSign = ({ d }) => jsx('svg', { width: 16, height: 16, viewBox: '0 0 24 24', 'aria-hidden': true, focusable: 'false', children: jsx('path', { d: RADIO_SIGNS[d] }) })

// What is on, or was on last: the station, its song where it says so, its sound, and the volume.
function OnAir({ player, ctx, small = false }) {
  const t = usePluginI18n(ID)
  const station = useValue(player.station), status = useValue(player.status), episode = useValue(player.episode), volume = useValue(player.volume), song = useOnAir(player, ctx)
  const live = !episode && status === 'live', connecting = !episode && status === 'connecting', failed = !episode && status === 'error', homepage = httpsUrl(station.homepage)
  const link = (href, title, children) => jsx('a', { href, title, target: '_blank', rel: 'noopener noreferrer', onClick: event => { event.preventDefault(); void ctx.os.openExternal(href) }, children })
  const under = failed ? 'This station is not answering. Press play to try again.' : connecting ? t('connecting') : !episode && status === 'elsewhere' ? t('elsewhere')
    : live && song.title ? jsxs('span', { children: [song.artist && (song.url ? link(song.url, t('artistProfile'), song.artist) : song.artist), song.artist && ', ', song.title] })
    : [t('liveRadio'), station.provider].filter(Boolean).join(', ')
  return jsxs('section', { className: 'rd-air', 'aria-label': t('nowPlaying'), 'data-radio-status': episode ? 'paused' : status, children: [
    jsx('button', { type: 'button', className: 'rd-go', 'aria-label': t(failed ? 'retry' : live || connecting ? 'pause' : 'play'), title: t(failed ? 'retry' : live || connecting ? 'pause' : 'play'),
      onClick: () => episode ? void player.play(station) : player.toggle(), children: connecting ? jsx(GlyphSpinner, { ariaLabel: t('connecting') }) : jsx(RadioSign, { d: live ? 'pause' : 'play' }) }),
    jsxs('div', { className: 'rd-name', children: [
      jsx('h2', { children: homepage ? jsx('button', { type: 'button', title: t('visit'), 'aria-label': `${station.name}, ${t('visit')}`, onClick: () => void ctx.os.openExternal(homepage), children: station.name }) : station.name }),
      jsx('p', { className: 'rd-song', role: 'status', title: live && song.title ? [song.artist, song.title].filter(Boolean).join(', ') : undefined, children: under })
    ] }),
    !small && jsx(Meter, { player, live }),
    !small && jsxs('div', { className: 'rd-side', children: [
      jsx(SmallAction, { label: t('next'), icon: NextArrow, size: 'icon-xs', onClick: () => player.step(1) }),
      jsx(SmallAction, { label: t(volume ? 'mute' : 'unmute'), icon: volume ? icons.Volume2 : icons.VolumeX, size: 'icon-xs', onClick: player.mute }),
      jsx('input', { type: 'range', className: 'hel-range hel-vol', style: rangeFill(volume, 100), min: 0, max: 100, step: 1, value: volume, 'aria-label': t('volume'), onChange: event => player.setVolume(Number(event.target.value)) })
    ] })
  ] })
}

// A named list: its heading, how many, and what chooses among them.
function PagePart({ name, count, picks, children }) {
  return jsxs('section', { className: 'rd-part', 'aria-label': name, children: [
    jsxs('div', { className: 'rd-head', children: [jsxs('h2', { children: [name, jsx('small', { children: count })] }), picks && jsx('div', { className: 'rd-picks', children: picks })] }), children] })
}

function RadioPage({ player, ctx, small, podcasts, onPodcast }) {
  const t = usePluginI18n(ID)
  const current = useValue(player.station), root = useRef(null), focus = useRef(null)
  const [opened, setOpened] = useState(() => player.station.get())
  const { search, setSearch, text, shows, results, pending, failed, starred } = useStationSearch(player, podcasts)
  // At rest a station from Radio Browser that is on, or was when the page opened, stands last, so that it can be starred
  // and nothing above it moves when another is chosen.
  const all = text ? results : uniqueStations([...results, opened, current])
  const kept = all.filter(starred), others = all.filter(item => !starred(item))
  // Starring moves the row to the other list; the keyboard stays on its star.
  useEffect(() => {
    const id = focus.current
    focus.current = null
    if (id !== null) [...root.current.querySelectorAll('.rd-row')].find(row => row.dataset.stationId === id)?.querySelector('.rd-star')?.focus()
  })
  const onStar = station => { focus.current = station.id; player.favorite(station) }
  const part = (name, count, rows) => jsx(PagePart, { name, count, children: jsx('ul', { children: rows }) }, name)
  const stations = (name, list) => list.length > 0 && part(name, list.length, list.map(station => jsx(RadioRow, { station, player, starred: starred(station), onStar }, station.id)))
  return jsxs('div', { ref: root, className: 'rd', children: [
    jsx('div', { className: 'rd-tools', children: jsx('div', { className: 'hel-searchrow rd-find', title: t('searchScope'), children: jsx(SearchField, { value: search, onChange: value => { setOpened(player.station.get()); setSearch(value) }, placeholder: t('search'), containerClassName: 'hermes-radio-search-field',
      trailingAction: pending ? jsx('span', { className: 'hermes-radio-search-loader', children: jsx(GlyphSpinner, { ariaLabel: t('searching') }) }) : null }) }) }),
    jsx(OnAir, { player, ctx, small }),
    stations(t('pinned'), kept),
    stations(t('stations'), others),
    text && shows.length > 0 && part(t('shows'), shows.length, shows.map(show => jsxs('li', { className: 'rd-row', children: [
      jsxs('button', { type: 'button', className: 'rd-open', onClick: () => onPodcast(show), children: [jsx('b', { children: show.title }), jsx('span', { children: `${show.count} episodes, ${show.unplayed} unplayed` })] })
    ] }, show.id))),
    failed && jsx('p', { className: 'rd-note', role: 'status', children: t('searchError') }),
    text && !pending && !failed && !results.length && !shows.length && jsx('p', { className: 'rd-note', role: 'status', children: t('noResults') })
  ] })
}

function libraryRequest(kind,owner,extra={}){
  return new Promise((resolve,reject)=>{
    let settled=false;const timer=setTimeout(()=>{settled=true;reject(Error('Episode library did not respond. Check that RSS Reader is enabled.'))},['play','download'].includes(kind)?650000:kind==='list'?3000:10000);
    window.dispatchEvent(new CustomEvent('hermes:rss-library:v1',{detail:{version:1,kind,owner,...extra,respond:result=>{if(settled)return;settled=true;clearTimeout(timer);result?.ok?resolve(result):reject(Error(result?.error||'Library request failed.'))}}}));
  });
}
function clock(value){const n=Math.max(0,Math.floor(Number(value)||0)),h=Math.floor(n/3600),m=Math.floor(n%3600/60),s=String(n%60).padStart(2,'0');return h?`${h}:${String(m).padStart(2,'0')}:${s}`:`${m}:${s}`}
function useMacMusic(music) {
  const state=useValue(music.state)
  useQuery({queryKey:[ID,'native-music'],queryFn:()=>music.refresh(),enabled:state.connected,refetchInterval:3000,staleTime:2000,retry:false,refetchOnWindowFocus:false})
  return state
}
// BEGIN WHOLE SONGS
// Hermes Music, where it is installed (music-player/ in the owner's repo): Apple's own web player in an app of its own,
// spoken to through the gateway (songs.py). Without it, here is false and songs are heard as previews.
function createSongDesk() {
  const state = atom({ here: null, signedIn: null })
  async function ask(params) {
    let told = null
    try { told = typeof host.request === 'function' ? await host.request(`plugin.${ID}.song`, params) : { here: false } } catch (error) { if (/unknown method|not found/i.test(String(error?.message))) told = { here: false } }
    if (typeof told?.here !== 'boolean') return null
    const signedIn = told.open && told.ready && typeof told.signedIn === 'boolean' ? told.signedIn : told.here ? state.get().signedIn : null
    if (told.here !== state.get().here || signedIn !== state.get().signedIn) state.set({ here: told.here, signedIn })
    return told
  }
  return { state, ask }
}
// The songs of a playlist from one of them on, with the face of an <audio>, so that everything that plays, pauses, moves or
// stops a sound here does the same to them. The other player goes on by itself; this one looks at it once a second.
class SongSound extends EventTarget {
  tagName = 'AUDIO'; dataset = {}; hidden = true; preload = ''; paused = true; ended = false; error = null; duration = NaN
  constructor(desk, songs, at) { super(); Object.assign(this, { desk, songs, at, session: randomUuid(), loud: 1, turn: 0, begun: false, started: false, told: false, gone: false, from: 0, base: 0, baseAt: 0, runs: false, sentAt: 0, onsong: null, onblind: null, frames: [], frame: '', seen: 0, watching: false }) }
  get song() { return this.songs[this.at] }
  get currentTime() { const at = this.base + (this.runs ? (performance.now() - this.baseAt) / 1000 : 0); return Number.isFinite(this.duration) ? Math.min(at, this.duration) : at }
  set currentTime(value) { this.base = value; this.baseAt = performance.now(); if (this.started) void this.tell('seek', { to: value }); else this.from = value; this.say('seeked') }
  get volume() { return this.loud }
  set volume(value) { this.loud = value; if (!this.started) return; clearTimeout(this.louder); this.louder = setTimeout(() => void this.tell('volume', { to: this.loud }), 80) }
  say(name) { this.dispatchEvent(new Event(name)) }
  // How the sound looks now, for the meter: the other player's own drawing, asked for some ten times a second while it is looked at.
  picture(columns) {
    this.seen = performance.now()
    if (!this.runs) return null
    if (!this.watching) void this.watch()
    while (this.frames.length && this.frames[0].due <= this.seen) this.frame = this.frames.shift().line
    const line = this.frame, level = at => (line.charCodeAt(Math.min(at, line.length - 1)) - 48) / 63
    return line ? Array.from({ length: columns }, (_, x) => { const at = x * (line.length - 1) / Math.max(1, columns - 1), low = Math.floor(at); return level(low) + (level(low + 1) - level(low)) * (at - low) }) : null
  }
  async watch() {
    this.watching = true
    for (let after = 0, none = 0; !this.gone && this.runs && performance.now() - this.seen < 1000;) {
      const began = performance.now(), told = await this.desk.ask({ do: 'picture', session: this.session, after }), here = performance.now(), got = told?.frames
      if (got?.list?.length) {
        after = got.n; none = 0
        // Shown a thirtieth of a second apart, as they were drawn, however unevenly they come.
        let due = Math.min(here + 120, Math.max(here, (this.frames.at(-1)?.due || 0) + 33))
        for (const line of got.list) { this.frames.push({ due, line }); due += 33 }
      } else if (++none === 20) this.onblind?.()
      await new Promise(done => setTimeout(done, Math.max(20, 100 - (performance.now() - began))))
    }
    this.watching = false; this.frames = []; this.frame = ''
  }
  async tell(word, more) { this.sentAt = performance.now(); const turn = this.turn, told = await this.desk.ask({ do: word, session: this.session, ...more }); if (told && !this.gone && turn === this.turn) this.take(told) }
  async play() {
    if (this.gone) return
    // After the last song, from the first.
    if (this.ended) { this.at = 0; this.from = 0; this.duration = NaN; this.onsong?.(this.song) }
    Object.assign(this, { paused: false, ended: false, error: null, told: false })
    if (this.begun) void this.tell('resume'); else { this.begun = true; void this.run(++this.turn) }
  }
  pause() { if (this.paused) return; this.paused = true; this.base = this.currentTime; this.runs = false; if (this.started) void this.tell('pause'); this.say('pause') }
  skip(by) { if (this.started) void this.tell(by > 0 ? 'next' : 'previous') }
  removeAttribute() {}
  // Read again from the start, as after a failure.
  load() { this.turn++; Object.assign(this, { begun: false, started: false, error: null }) }
  remove() { this.gone = true; this.turn++; clearTimeout(this.louder) }
  // The other player is gone or belongs to someone else: the next press starts anew, from here.
  rest() { this.from = this.currentTime; this.load(); this.runs = false; if (!this.paused) { this.paused = true; this.say('pause') } }
  fail(why) { this.load(); Object.assign(this, { error: { message: why }, paused: true, runs: false }); this.say('error') }
  async run(turn) {
    const live = () => !this.gone && turn === this.turn, wait = ms => new Promise(done => setTimeout(done, ms)), since = Date.now()
    for (let word = 'open'; ; word = 'look') {
      const told = await this.desk.ask({ do: word })
      if (!live()) return
      if (told?.here === false) return this.fail('missing')
      if (told?.open && told.ready && told.signedIn === false) return this.fail('signed out')
      if (told?.open && told.ready && told.signedIn) break
      if (Date.now() - since > 30000) return this.fail('silent')
      await wait(400)
      if (!live()) return
    }
    if (this.paused) { this.begun = false; return }
    // At most 500 at once: from this one on, and what fits before it.
    const first = this.songs.length > 500 ? Math.min(this.at, this.songs.length - 500) : 0
    const told = await this.desk.ask({ do: 'start', songs: this.songs.slice(first, first + 500), at: this.at - first, session: this.session, volume: this.loud })
    if (!live()) return
    if (!told?.ok) return this.fail('silent')
    this.started = true; this.sentAt = performance.now()
    if (this.paused) void this.tell('pause')
    for (let missed = 0; ;) {
      await wait(this.told && this.paused ? 3000 : this.told ? 1000 : 400)
      if (!live()) return
      const now = await this.desk.ask({ do: 'look' })
      if (!live()) return
      if (now) { missed = 0; this.take(now) } else if (++missed > 5) return this.fail('silent')
      if (!live()) return
    }
  }
  take(now) {
    if (now.here === false) return this.fail('missing')
    if (!now.open || now.session !== this.session) return this.paused || now.open ? this.rest() : this.fail('silent')
    if (now.state === 'failed') return this.fail(now.problem || 'failed')
    const at = now.song === this.song ? this.at : this.songs.indexOf(now.song)
    if (at >= 0 && at !== this.at) { this.at = at; this.from = 0; this.onsong?.(this.song) }
    if (now.duration > 0 && now.duration !== this.duration) { const first = !Number.isFinite(this.duration); this.duration = now.duration; this.say(first ? 'loadedmetadata' : 'durationchange') }
    const plays = now.state === 'playing', settled = performance.now() - this.sentAt > 1500
    // Whole seconds come from there: our own clock goes on unless the two part.
    if (!plays || !this.runs || Math.abs(this.currentTime - now.time) > 1.6) { this.base = now.time; this.baseAt = performance.now() }
    this.runs = plays && !this.paused
    if (plays && this.from > 1 && !this.paused) { const to = this.from; this.from = 0; this.currentTime = to }
    if (plays && !this.told && !this.paused) { this.told = true; this.say('playing') }
    else if (now.state === 'paused' && !this.paused && settled) { this.paused = true; this.say('pause') }
    else if (now.state === 'ended' && this.told && settled) { this.load(); Object.assign(this, { ended: true, paused: true, runs: false }); this.say('ended'); return }
    this.say('timeupdate')
  }
}
// END WHOLE SONGS
// BEGIN PLAYLISTS
// Apple Music playlists, added by their links: Hermes reads the playlist's public page for its name, maker, number of
// songs and cover, and a press opens it in the Music app, which plays it. Starred ones stand in the right sidebar.
// No account, no key, nothing asked of the Music app. The list is in music-playlists.json, a cover in music-art-<id>.json,
// its songs in music-songs-<id>.json. The page holds the songs too; Apple's open catalogue (itunes.apple.com/lookup) has a
// preview of half a minute for each, which Hermes's own player plays where whole songs (above) cannot be had.
const PLAYLISTS_FILE = 'music-playlists.json', PLAYLISTS_PREVIOUS = 'music-playlists.previous.json', PLAYLIST_LIMIT = 200
const playlistArtFile = id => `music-art-${id}.json`, playlistSongsFile = id => `music-songs-${id}.json`, SONG_LIMIT = 1000
const SHARE_HOW = 'In Music, open the playlist, choose Share and copy its link.'
// What was pasted, as the playlist's own address: https, without anything after the path.
function playlistAddress(raw) {
  let text = String(raw ?? '').trim()
  // The code Apple gives for a web page holds the same link.
  if (/^<iframe\s/i.test(text)) text = new DOMParser().parseFromString(text, 'text/html').querySelector('iframe')?.getAttribute('src')?.trim() || ''
  text = text.replace(/^https:\/\/embed\.music\.apple\.com\//i, 'https://music.apple.com/')
  if (!text) feedFail(`Paste a playlist’s link first. ${SHARE_HOW}`)
  let url
  try { url = new URL(/^(music|itmss?):\/\//i.test(text) ? text.replace(/^\w+/, 'https') : /^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`) } catch { feedFail(`That is not a playlist’s link. ${SHARE_HOW}`) }
  if (!['http:', 'https:'].includes(url.protocol) || url.hostname !== 'music.apple.com' || url.port || url.username) feedFail(`That is not an Apple Music link. ${SHARE_HOW}`)
  if (/^\/(?:[a-z]{2}\/)?library\//.test(url.pathname)) feedFail(`That link works only in your own library. ${SHARE_HOW}`)
  const found = /^\/([a-z]{2})\/playlist\/(?:([^/]{1,300})\/)?(pl\.[A-Za-z0-9-]{4,80})\/?$/.exec(url.pathname)
  if (!found) feedFail(`That is not a playlist’s link. ${SHARE_HOW}`)
  return { key: found[3], url: `https://music.apple.com/${found[1]}/playlist/${found[2] ? `${found[2]}/` : ''}${found[3]}` }
}
// The songs, from what Apple's page is drawn from. Its shape is Apple's own business: whatever is not as expected is left
// out, and a page without any leaves a playlist that only opens in Music.
function readPlaylistSongs(doc) {
  const words = value => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, 300) : '', names = list => (Array.isArray(list) ? list : []).map(link => words(link?.title)).filter(Boolean), out = []
  let maker = ''
  let data = null
  try { data = JSON.parse(doc.querySelector('script#serialized-server-data')?.textContent || 'null') } catch {}
  const pages = Array.isArray(data) ? data : Array.isArray(data?.data) ? data.data : []
  for (const page of pages) for (const part of Array.isArray(page?.data?.sections) ? page.data.sections : []) {
    if (part?.itemKind === 'containerDetailHeaderLockup') maker ||= names(part.items?.[0]?.subtitleLinks).join(', ')
    if (part?.itemKind !== 'trackLockup' || !Array.isArray(part.items)) continue
    for (const one of part.items) {
      const at = one?.contentDescriptor, id = String(at?.identifiers?.storeAdamID ?? ''), title = words(one?.title)
      if (!/^\d{1,20}$/.test(id) || !title || out.length >= SONG_LIMIT) continue
      const url = webAddress(at.url, 'https://music.apple.com'), art = String(one.artwork?.dictionary?.url || ''), ms = Number(one.duration)
      out.push({ id, title, artist: names(one.subtitleLinks).join(', ') || words(one.artistName), album: (names(one.tertiaryLinks)[0] || '').replace(/ - (Single|EP)$/, ''), seconds: ms > 0 && ms < 86400000 ? Math.round(ms / 1000) : 0,
        url: /^https:\/\/music\.apple\.com\//.test(url) ? url : '', art: /^https:\/\/[a-z0-9-]+\.mzstatic\.com\/image\/thumb\/[^{}?#]+\/\{w\}x\{h\}/.test(art) ? art.replace(/\/\{w\}x\{h\}[^/]*$/, '/96x96bb.jpg') : '' })
    }
  }
  return { maker, songs: out }
}
function readPlaylistPage(text) {
  const doc = new DOMParser().parseFromString(text, 'text/html'), words = value => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, 300) : ''
  let facts = {}
  for (const node of doc.querySelectorAll('script[type="application/ld+json"]')) try { const value = JSON.parse(node.textContent); if (value?.['@type'] === 'MusicPlaylist') { facts = value; break } } catch {}
  const meta = name => doc.querySelector(`meta[name="${name}"],meta[property="${name}"]`)?.getAttribute('content') || ''
  const title = words(facts.name) || words(meta('apple:title'))
  if (!title) feedFail(`Apple shows nothing at that link. ${SHARE_HOW}`)
  const count = Number(facts.numTracks ?? meta('music:song_count')), art = webAddress(meta('og:image'), 'https://music.apple.com')
  const held = readPlaylistSongs(doc)
  return { title, maker: words(facts.author?.name) || held.maker, count: Number.isSafeInteger(count) && count > 0 ? count : held.songs.length, songs: held.songs,
    // Only Apple's own picture server; the square cover instead of the wide one made for messages.
    art: /^https:\/\/[a-z0-9-]+\.mzstatic\.com\/image\/thumb\//.test(art) ? art.replace(/\?.*$/, '').replace(/\/[^/]*$/, '/400x400bb.jpg') : '' }
}
function createPlaylistStore(ctx, player) {
  const files = ctx.files, state = atom({ loaded: false, lists: [], art: {}, songs: {}, taste: null, note: '', problem: '' }), patch = values => state.set({ ...state.get(), ...values })
  // Whether the older way, controlling the Music app itself, is offered (createMacMusic). A Mac whose security software
  // stops that says no in music-control.json: {"allowed": false}. Not offered until that is known.
  const control = atom(false)
  const valid = one => one && /^m[0-9a-f]{12}$/.test(one.id) && typeof one.title === 'string' && /^https:\/\/music\.apple\.com\/[a-z]{2}\/playlist\//.test(one.url)
  const readJson = async name => { const read = await files.readText('data', name); if (!read?.ok) return null; try { return JSON.parse(read.text) } catch { return undefined } }
  const writeJson = async (name, value) => { const wrote = await files.writeText('data', name, JSON.stringify(value)); if (!wrote?.ok) feedFail('Hermes could not keep that. Check free disk space.') }
  let loading = null, queue = Promise.resolve(), refreshing = false
  const serial = work => { const next = queue.catch(() => {}).then(work); queue = next; return next }
  const available = () => typeof files?.readText === 'function' && typeof files?.writeText === 'function'
  const load = () => loading ??= (async () => {
    if (!available()) { patch({ loaded: true, problem: 'This Hermes cannot keep playlists.' }); return }
    const said = await files.readText('data', 'music-control.json').catch(() => null)
    control.set(said?.ok ? !/"allowed"\s*:\s*false/.test(said.text) : said?.error === 'missing')
    let data = await readJson(PLAYLISTS_FILE)
    if (data === undefined || data && !Array.isArray(data.lists)) data = await readJson(PLAYLISTS_PREVIOUS)
    const lists = Array.isArray(data?.lists) ? data.lists.filter(valid).slice(0, PLAYLIST_LIMIT) : [], art = {}
    await Promise.all(lists.map(async one => { const kept = await readJson(playlistArtFile(one.id)).catch(() => null); if (ART_KEPT.test(kept?.art || '')) art[one.id] = kept.art }))
    patch({ loaded: true, lists, art })
  })().catch(() => patch({ loaded: true, problem: 'Your playlists could not be read.' }))
  const save = lists => serial(async () => {
    const before = state.get().lists
    if (before.length) await writeJson(PLAYLISTS_PREVIOUS, { version: 1, lists: before }).catch(() => {})
    await writeJson(PLAYLISTS_FILE, { version: 1, lists })
    patch({ lists })
  })
  async function look(address) {
    const got = await download(new URL(address.url), { as: 'page', accept: PAGE_ACCEPT }).catch(error => { if (/error 404/.test(error?.message)) feedFail(`Apple shows nothing at that link. ${SHARE_HOW}`); throw error })
    return readPlaylistPage(decodeFeedText(got.bytes, got.type))
  }
  async function keepArt(id, address) {
    const art = address ? await smallPicture(address).catch(() => '') : ''
    if (!ART_KEPT.test(art) || art.length > 200000 || !state.get().lists.some(one => one.id === id)) return
    await writeJson(playlistArtFile(id), { version: 1, id, art })
    patch({ art: { ...state.get().art, [id]: art } })
  }
  const goodSong = one => one && /^\d{1,20}$/.test(one.id) && typeof one.title === 'string' && typeof one.artist === 'string'
  async function keepSongs(id, songs) {
    if (!songs?.length || !state.get().lists.some(one => one.id === id)) return
    await writeJson(playlistSongsFile(id), { version: 1, id, songs })
    patch({ songs: { ...state.get().songs, [id]: songs } })
  }
  // A playlist's songs, from their file; one added before songs were kept is read now. [] when Apple shows none.
  async function readSongs(id) {
    await load()
    if (state.get().songs[id]?.length) return
    const kept = await readJson(playlistSongsFile(id)).catch(() => null), songs = Array.isArray(kept?.songs) ? kept.songs.filter(goodSong).slice(0, SONG_LIMIT) : []
    if (songs.length) { patch({ songs: { ...state.get().songs, [id]: songs } }); return }
    const list = state.get().lists.find(one => one.id === id), got = list && await look(list)
    if (got?.songs.length) await keepSongs(id, got.songs); else patch({ songs: { ...state.get().songs, [id]: [] } })
  }
  // Previews. Where each is, as Apple's catalogue says, asked for a whole playlist at once and only when one is wanted.
  const previews = new Map()
  let turn = 0
  async function findPreviews(list, songs) {
    const country = /^https:\/\/music\.apple\.com\/([a-z]{2})\//.exec(list.url)?.[1] || 'us', asked = songs.filter(one => !previews.has(one.id)).map(one => one.id)
    for (let at = 0; at < asked.length; at += 150) {
      const part = asked.slice(at, at + 150), found = await fetchJson(`https://itunes.apple.com/lookup?country=${country}&id=${part.join(',')}`, AbortSignal.timeout(15000))
      if (!Array.isArray(found?.results)) throw Error('Apple did not answer.')
      for (const id of part) previews.set(id, '')
      for (const one of found.results) if (previews.has(String(one?.trackId)) && /^https:\/\/audio-ssl\.itunes\.apple\.com\/[^?#]+$/.test(one.previewUrl || '')) previews.set(String(one.trackId), one.previewUrl)
    }
  }
  async function taste(listId, songId) {
    const mine = ++turn, before = player.now(), list = state.get().lists.find(one => one.id === listId), songs = state.get().songs[listId] || [], song = songs.find(one => one.id === songId), still = () => mine === turn && (player.now() === before || (patch({ taste: null }), false))
    if (!list || !song) return
    patch({ taste: { list: listId, song: songId, wait: true } })
    try {
      if (!previews.has(songId)) await findPreviews(list, songs).catch(() => feedFail('Apple’s previews could not be reached. Try again in a moment.'))
      if (!still()) return
      const address = previews.get(songId)
      if (!address) feedFail(`Apple has no preview of ${song.title}. It plays in Music.`)
      const got = await fetch(address, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(20000) }).catch(() => null), body = got?.ok ? await got.arrayBuffer().catch(() => null) : null
      if (!still()) return
      if (!body?.byteLength || body.byteLength > 8000000) feedFail(`The preview of ${song.title} could not be fetched. Try again in a moment.`)
      if (!player.play({ owner: player.owner(), id: `song:${song.id}`, title: song.title, show: song.artist, source: song.url, mediaType: 'audio/mp4', blob: new Blob([body], { type: 'audio/mp4' }) })) feedFail(`The preview of ${song.title} could not be played.`)
      patch({ taste: { list: listId, song: songId, wait: false } })
    } catch (error) { if (mine !== turn) return; patch({ taste: null }); throw error }
  }
  // The whole song, and the rest of the playlist after it; where that cannot be, its preview, and why.
  const WHY = { 'signed out': 'Sign in to Apple Music to hear whole songs. Until then these are previews.', silent: 'The player of whole songs did not answer. This is a preview.' }
  async function playSong(listId, songId) {
    if (player.desk.state.get().here === null) await player.desk.ask({ do: 'look' })
    patch({ note: '' })
    if (!player.desk.state.get().here) return taste(listId, songId)
    const songs = state.get().songs[listId] || [], at = songs.findIndex(one => one.id === songId), byId = new Map(songs.map(one => [one.id, one]))
    if (at < 0) return
    turn++
    const about = id => { const one = byId.get(id); if (!one) return null; patch({ taste: { list: listId, song: id, wait: false } }); return { id: `song:${id}`, title: one.title, show: one.artist, source: httpsUrl(one.url) || null } }
    const sound = new SongSound(player.desk, songs.map(one => one.id), at), first = about(songId), fall = () => {
      const why = sound.error?.message
      if (!sound.gone && player.now() === `song:${sound.song}`) { patch({ note: WHY[why] || (why === 'missing' ? '' : `Apple did not play ${byId.get(sound.song)?.title || 'this song'}. This is a preview.`) }); void taste(listId, sound.song).catch(() => {}) }
    }
    sound.addEventListener('error', () => queueMicrotask(fall))
    if (!player.play({ owner: player.owner(), ...first, mediaType: 'audio/mp4', sound, about })) feedFail(`${first.title} could not be played.`)
  }
  const hush = () => { turn++; patch({ taste: null }) }
  // After one has ended: the next in its playlist that has a preview.
  async function next(id) {
    const was = state.get().taste
    if (!was || was.wait || id !== `song:${was.song}`) return
    const songs = state.get().songs[was.list] || [], at = songs.findIndex(one => one.id === was.song), to = songs.slice(at + 1).find(one => previews.get(one.id))
    if (at >= 0 && to) await taste(was.list, to.id).catch(() => {})
  }
  async function openSong(song) {
    player.pauseForMusic()
    if (song.url && !await ctx.os.openExternal(song.url.replace(/^https/, 'music'))) await ctx.os.openExternal(song.url)
  }
  async function add(raw) {
    const address = playlistAddress(raw)
    await load()
    if (!available()) feedFail('This Hermes cannot keep playlists.')
    const had = state.get().lists.find(one => one.key === address.key)
    if (had) return { list: had, had: true }
    if (state.get().lists.length >= PLAYLIST_LIMIT) feedFail(`Hermes keeps at most ${PLAYLIST_LIMIT} playlists.`)
    const { art, songs, ...facts } = await look(address), now = new Date().toISOString()
    const list = { id: `m${randomUuid().replaceAll('-', '').slice(0, 12)}`, ...address, ...facts, starred: now, added: now, read: now }
    await save([list, ...state.get().lists])
    void keepArt(list.id, art).catch(() => {}); await keepSongs(list.id, songs).catch(() => {})
    return { list, had: false }
  }
  const star = (id, on) => save(state.get().lists.map(one => one.id === id ? { ...one, starred: on ? new Date().toISOString() : '' } : one))
  async function remove(id) {
    const at = state.get().lists.findIndex(one => one.id === id), list = state.get().lists[at]
    if (!list) return () => {}
    await save(state.get().lists.filter(one => one.id !== id))
    // Put back where it was; its cover is still in its file.
    return () => { const lists = [...state.get().lists]; if (!lists.some(one => one.key === list.key)) lists.splice(at, 0, list); return save(lists) }
  }
  // Names, numbers and covers change: each is read again when the page opens, at most once a day, one after another.
  async function refresh() {
    await load()
    if (refreshing) return
    refreshing = true
    try {
      for (const one of state.get().lists) {
        if (Date.now() - Date.parse(one.read || 0) < 86400000) continue
        const got = await look(one).catch(() => null), read = new Date().toISOString()
        await save(state.get().lists.map(now => now.id === one.id ? { ...now, ...(got ? { title: got.title, maker: got.maker, count: got.count } : {}), read } : now))
        if (got) { await keepArt(one.id, got.art).catch(() => {}); await keepSongs(one.id, got.songs).catch(() => {}) }
      }
    } catch {} finally { refreshing = false }
  }
  // Straight to the Music app; an app from before that was allowed opens the page in the browser, which offers Music.
  async function openInMusic(list) {
    player.pauseForMusic()
    if (!await ctx.os.openExternal(list.url.replace(/^https/, 'music'))) await ctx.os.openExternal(list.url)
  }
  // The first starred stands first, so none moves when another is starred.
  const starred = () => state.get().lists.filter(one => one.starred).sort((a, b) => a.starred < b.starred ? -1 : 1)
  return { state, control, load, add, star, remove, refresh, open: openInMusic, starred, readSongs, playSong, taste, hush, next, openSong }
}
const playlistFacts = list => [list.maker, list.count ? plural(list.count, 'song') : ''].filter(Boolean).join(' · ')
function usePlaylists(store) {
  const s = useValue(store.state)
  const [text, setText] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState(null), alive = useRef(true)
  useEffect(() => { alive.current = true; void store.refresh(); return () => { alive.current = false } }, [store])
  const act = work => { setError(''); Promise.resolve().then(work).catch(problem => { if (alive.current) setError(feedMessage(problem)) }) }
  const add = async event => {
    event.preventDefault()
    if (busy) return
    setBusy(true); setNotice(null); setError('')
    try { const { list, had } = await store.add(text); if (alive.current) { setText(''); setNotice({ line: had ? `${list.title} is already here.` : `Added ${list.title}.` }) } }
    catch (problem) { if (alive.current) setError(feedMessage(problem)) } finally { if (alive.current) setBusy(false) }
  }
  const line = error || (busy ? 'Reading the playlist…' : notice?.line) || s.problem || SHARE_HOW
  const write = value => { setText(value); setError(''); setNotice(null) }
  const remove = list => act(async () => { const back = await store.remove(list.id); setNotice({ line: `Removed ${list.title}. It is still in Music.`, back }) })
  const putBack = notice?.back && (() => act(async () => { await notice.back(); setNotice(null) }))
  return { s, text, write, add, busy, error, line, quiet: !error && !busy && !notice && !s.problem, act, remove, putBack }
}
// One song: a press plays it, whole where that can be, or stops it.
function SongLine({ song, whole, on, playing, waiting, onPlay, onOpen }) {
  const verb = playing ? 'Pause' : whole ? 'Play' : 'Play a preview of'
  return jsxs('li', { className: 'rd-row pl-row', 'data-on': on, children: [
    jsxs('button', { type: 'button', className: 'rd-open', 'aria-label': `${verb} ${song.title}, ${song.artist}`, 'aria-current': on ? 'true' : undefined, title: playing ? 'Pause' : whole ? 'Play' : 'Play a preview', onClick: onPlay, children: [
      jsxs('span', { className: 'pl-art', children: [jsx(Cover, { art: song.art, title: song.title, size: 32 }), jsx('i', { 'aria-hidden': true, children: waiting ? jsx(GlyphSpinner, { ariaLabel: 'Loading' }) : jsx(RadioSign, { d: playing ? 'pause' : 'play' }) })] }),
      jsx('b', { children: song.title }), jsx('span', { children: song.artist })
    ] }),
    song.url && jsx(IconAction, { icon: 'external', className: 'rd-bin', label: `Open ${song.title} in Music`, title: 'Open in Music', onClick: onOpen }),
    jsx('span', { className: 'rd-fact pl-album', title: song.album, children: song.album }),
    jsx('span', { className: 'rd-fact pl-long', children: song.seconds ? clock(song.seconds) : '' })
  ] })
}
// The song that is on: its name, its sound as it moves, the place in it, its time.
function SongNow({ player, song, whole, place = whole ? 'Place in the song' : 'Place in the preview', skips = false }) {
  const at = useValue(player.position), status = useValue(player.status)
  return jsxs('div', { className: 'pl-now', children: [
    jsx('b', { children: [song.title, song.artist].filter(Boolean).join(', ') }),
    jsxs('span', { className: 'pl-sound', children: [jsx(Meter, { player, live: status === 'playing' }),
      jsx('input', { type: 'range', className: 'hel-range', style: rangeFill(at.time, at.duration), min: 0, max: at.duration || 0, step: 1, value: Math.min(at.time, at.duration || 0), disabled: !at.duration, 'aria-label': place, 'aria-valuetext': `${clock(at.time)} of ${clock(at.duration)}`, onChange: event => player.seek(Number(event.target.value)) })] }),
    jsx('span', { children: at.duration ? `${clock(at.time)} of ${clock(at.duration)}` : '' }),
    skips && jsx('span', { className: 'pl-skips', children: [[-15, SKIP.back, 'Back 15 seconds'], [30, SKIP.ahead, 'Ahead 30 seconds']].map(([by, d, name]) => jsx('button', { type: 'button', className: 'hel-icon-act rd-skip', disabled: !at.duration, 'aria-label': name, title: name, onClick: () => player.seek(player.position.get().time + by), children: jsx('svg', { viewBox: '0 0 24 24', 'aria-hidden': true, focusable: 'false', children: jsx('path', { d }) }) }, name)) })
  ] })
}
function PlaylistSongs({ player, list, star, onBack }) {
  const store = player.playlists, s = useValue(store.state), desk = useValue(player.songs.state), episode = useValue(player.episode), status = useValue(player.status), songs = s.songs[list.id], root = useRef(null), alive = useRef(true)
  const [error, setError] = useState('')
  const act = work => { setError(''); Promise.resolve().then(work).catch(problem => { if (alive.current) setError(feedMessage(problem)) }) }
  useEffect(() => { alive.current = true; act(() => store.readSongs(list.id)); void player.songs.ask({ do: 'look' }); if (root.current?.getBoundingClientRect().top < 0) root.current.scrollIntoView({ block: 'start' }); root.current?.querySelector('.pl-back')?.focus({ preventScroll: true }); return () => { alive.current = false } }, [store, list.id])
  const taste = s.taste?.list === list.id ? s.taste : null, on = song => taste?.song === song.id && (taste.wait || episode?.id === `song:${song.id}`)
  const connecting = status === 'connecting'
  const now = taste && !taste.wait && songs?.find(song => song.id === taste.song && episode?.id === `song:${song.id}`), playing = status === 'playing' || status === 'connecting'
  const press = song => act(() => taste?.wait && taste.song === song.id ? store.hush() : now?.id === song.id && status !== 'ended' ? player.toggle() : store.playSong(list.id, song.id)), whole = (songs || []).reduce((sum, song) => sum + song.seconds, 0)
  return jsxs('div', { ref: root, className: 'rd', 'aria-label': list.title, onKeyDown: event => { if (event.key === 'Escape') { event.stopPropagation(); onBack() } }, children: [
    jsx('div', { className: 'rd-tools', children: jsxs('button', { type: 'button', className: 'pl-back', onClick: onBack, children: [jsx(Icon, { name: 'back', size: 16 }), 'All playlists'] }) }),
    jsxs('section', { className: 'pl-top', 'aria-label': 'Playlist', children: [
      jsx('span', { className: 'pl-cover', children: jsx(Cover, { art: s.art[list.id], title: list.title, size: 148 }) }),
      jsxs('div', { children: [jsx('h2', { children: list.title }), jsx('p', { children: [list.maker, plural(songs?.length && songs.length >= list.count ? songs.length : list.count, 'song'), whole && songs.length >= list.count ? spoken(whole) : ''].filter(Boolean).join(', ') }), now && jsx(SongNow, { player, song: now, whole: episode.whole })] }),
      jsxs('div', { className: 'pl-act', children: [star(list), jsx('button', { type: 'button', className: 'pl-open', onClick: () => act(() => store.open(list)), children: 'Open in Music' })] })
    ] }),
    s.note && !error && jsxs('p', { className: 'rd-note', role: 'status', children: [s.note, desk.signedIn === false && ' ', desk.signedIn === false && jsx(TextAction, { onClick: () => void player.songs.ask({ do: 'show' }), children: 'Sign in' })] }),
    (error || !songs || !songs.length) && jsx('p', { className: 'rd-note', role: error ? 'alert' : 'status', children: error || (songs ? 'Apple does not show this playlist’s songs. It opens in Music.' : 'Reading the songs…') }),
    songs?.length > 0 && jsx(PagePart, { name: 'Songs', count: list.count > songs.length ? `first ${songs.length} of ${list.count}` : songs.length, children: jsx('ul', { children: songs.map((song, at) => jsx(SongLine, { song, whole: !!desk.here, on: !!on(song), playing: now?.id === song.id && playing, waiting: taste?.song === song.id && (taste.wait || now?.id === song.id && connecting), onPlay: () => press(song), onOpen: () => act(() => store.openSong(song)) }, `${song.id}:${at}`)) }) })
  ] })
}
// Playlists: the starred ones as covers, the others one line each. One that is pressed shows its songs in their place.
function PlaylistsPage({ player, side = false }) {
  const store = player.playlists, control = useValue(store.control), { s, text, write, add, busy, error, line, quiet, act, remove, putBack } = usePlaylists(store)
  const asked = useValue(player.sideList), [shownId, setShownId] = useState(() => side && player.sideList.get()?.tab === 'music' && player.sideList.get().id || null), shown = s.lists.find(list => list.id === shownId), from = useRef(null), root = useRef(null)
  useEffect(() => { if (side) { from.current = null; setShownId(asked?.tab === 'music' ? asked.id : null) } }, [side, asked])
  // Back again, the keyboard stands on the one it left.
  useEffect(() => { if (shownId || !from.current) return; const id = from.current; from.current = null; root.current?.querySelector(`[data-list="${id}"]`)?.focus() }, [shownId])
  const open = list => ({ type: 'button', 'data-list': list.id, title: list.title, 'aria-label': `Songs of ${list.title}`, onClick: () => { from.current = list.id; setShownId(list.id) } }), songs = list => list.count ? plural(list.count, 'song') : ''
  const star = list => jsx(IconAction, { icon: 'star', className: 'hel-star rd-star', 'aria-pressed': !!list.starred, label: `${list.starred ? 'Unstar' : 'Star'} ${list.title}`, title: list.starred ? 'Starred: in the right sidebar' : 'Star: show in the right sidebar', onClick: () => act(() => store.star(list.id, !list.starred)) })
  const bin = list => jsx(IconAction, { icon: 'bin', className: 'rd-bin', label: `Remove ${list.title}`, title: 'Remove from Hermes', onClick: () => remove(list) })
  const starred = s.lists.filter(list => list.starred), others = s.lists.filter(list => !list.starred)
  if (shown) return jsx('div', { className: 'hel-root', children: jsx(PlaylistSongs, { player, list: shown, star, onBack: () => setShownId(null) }) })
  return jsx('div', { className: 'hel-root', children: jsxs('div', { ref: root, className: 'rd', 'aria-label': 'Playlists', children: [
    jsx('div', { className: 'rd-tools', children: jsxs('form', { className: 'hel-searchrow rd-find', noValidate: true, onSubmit: add, children: [
      jsx(Icon, { name: 'plus', size: 15 }),
      jsx('input', { type: 'text', autoComplete: 'off', spellCheck: false, value: text, placeholder: 'Paste a playlist’s link', 'aria-label': 'Add a playlist', onChange: event => write(event.target.value) }),
      text && !busy && jsx(IconAction, { icon: 'close', label: 'Clear', onClick: () => write('') })
    ] }) }),
    (!quiet || s.loaded && !s.lists.length) && jsxs('p', { className: 'rd-note', role: error ? 'alert' : 'status', children: [line, putBack && ' ', putBack && jsx(TextAction, { onClick: putBack, children: 'Put back' })] }),
    starred.length > 0 && jsx(PagePart, { name: 'Starred', count: starred.length, children: jsx('ul', { className: 'rd-covers', children: starred.map(list => jsxs('li', { children: [
      jsxs('button', { ...open(list), className: 'rd-cover', children: [jsx(Cover, { art: s.art[list.id], title: list.title, size: 184 }), jsx('b', { children: list.title }), jsx('small', { children: songs(list) || list.maker })] }),
      jsxs('div', { className: 'rd-over', children: [star(list), bin(list)] })
    ] }, list.id)) }) }),
    others.length > 0 && jsx(PagePart, { name: 'Playlists', count: others.length, children: jsx('ul', { children: others.map(list => jsxs('li', { className: 'rd-row', children: [
      jsxs('button', { ...open(list), className: 'rd-open', children: [jsx('span', { className: 'rd-thumb', children: jsx(Cover, { art: s.art[list.id], title: list.title, size: 32 }) }), jsx('b', { children: list.title }), list.maker && jsx('span', { children: list.maker })] }),
      bin(list), jsx('span', { className: 'rd-fact', children: songs(list) }), star(list)
    ] }, list.id)) }) }),
    control && jsx(MacMusicView, { player })
  ] }) })
}
// END PLAYLISTS
function MacMusicView({player}) {
  const music=player.music,s=useMacMusic(music)
  const invoke=work=>{try{Promise.resolve(work()).catch(()=>{})}catch{}}
  const shown=[...new Map([...s.playlists,...s.selected].map(p=>[p.id,p])).values()]
  const own=s.owned&&s.now?.trackId===s.owned.trackId,selected=own&&s.selected.some(p=>p.id===s.owned.playlistId)
  return jsxs('div',{className:'hel-root hel-music','aria-label':'Mac Music library',children:[
    jsx('p',{className:'hel-now-meta',children:'Connect to the Music app on this Mac. macOS may ask for Automation approval for Hermes or its helper; approve it yourself. Only selected playlists appear here. Selecting a playlist adds all of its songs here automatically. Nothing plays or downloads until you choose to play.'}),
    !s.connected&&jsx('div',{className:'hel-buttons',children:jsx('button',{type:'button',className:'hel-control',disabled:s.pending,onClick:()=>invoke(()=>music.connect()),children:s.pending?'Working…':'Connect Music'})}),
    s.error&&jsx('p',{className:'hel-error',role:'alert',children:s.error}),
    s.connected&&jsxs('div',{children:[
      jsxs('details',{open:true,children:[
        jsxs('summary',{className:'hel-group',children:[jsx('span',{children:'Choose playlists'}),jsx('span',{className:'hel-group-count',children:`${s.playlists.length} of ${s.playlistTotal} playlists listed, ${s.selected.length} selected`})]}),
        jsx('p',{className:'hel-now-meta',children:'No playlists are selected automatically. Unchecking removes only this Hermes selection, never songs or playlists in Music.'}),
        jsx('div',{children:shown.map(p=>{
          const chosen=s.selected.some(v=>v.id===p.id)
          return jsxs('div',{className:'hel-row hel-playlist',children:[
            jsxs('label',{className:'hel-check',title:p.id,children:[jsx('input',{type:'checkbox',checked:chosen,disabled:s.pending,onChange:e=>invoke(()=>music.select(p.id,e.target.checked))}),jsx('span',{children:p.name})]}),
            chosen&&jsx('button',{type:'button',className:'hel-quiet',disabled:s.pending,onClick:()=>invoke(()=>music.browse(p.id)),children:s.attached[p.id]?`Show ${s.attached[p.id].total} songs`:'Add songs'})
          ]},p.id)
        })})
      ]}),
      jsxs('div',{className:'hel-buttons',children:[
        s.nextPlaylist!==null&&jsx('button',{type:'button',className:'hel-control',disabled:s.pending,onClick:()=>invoke(()=>music.morePlaylists()),children:'More playlists'}),
        jsx('button',{type:'button',className:'hel-control',disabled:s.pending,onClick:()=>invoke(()=>music.connect()),children:s.pending?'Working…':'Refresh playlists'})
      ]}),
      s.loading&&jsxs('div',{className:'hel-buttons',children:[jsx('span',{role:'status',children:`Adding songs: ${s.loading.loaded}${s.loading.total===null?'':' of '+s.loading.total}`}),jsx('button',{type:'button',className:'hel-control',onClick:()=>music.cancelLoad(),children:'Cancel loading'})]}),
      s.tracks&&jsxs('section',{'aria-label':'Selected playlist tracks',children:[
        jsxs('h3',{className:'hel-group',style:{marginTop:28},children:[jsx('span',{children:s.selected.find(p=>p.id===s.browsing)?.name}),jsx('span',{className:'hel-group-count',children:s.tracks.complete?`${s.tracks.total} songs attached`:`${s.tracks.rows.length} of ${s.tracks.total} songs loaded — incomplete`})]}),
        jsx('div',{children:s.tracks.rows.length?s.tracks.rows.map(row=>jsxs('article',{className:'hel-row',children:[
          jsxs('div',{className:'hel-copy',children:[jsx('h4',{children:row.name}),jsx('span',{className:'hel-row-sub',children:[row.artist,clock(row.duration)].filter(Boolean).join(', ')})]}),
          jsx('button',{className:'hel-btn hel-play',type:'button','aria-label':'Play '+row.name,disabled:s.pending,onClick:()=>invoke(()=>music.play(row)),children:'Play in Music'})
        ]},row.id+':'+row.index)):jsx('p',{className:'hel-empty',children:'This playlist has no available tracks.'})}),
        jsx('div',{className:'hel-buttons',children:jsx('button',{type:'button',className:'hel-control',disabled:s.pending,onClick:()=>invoke(()=>music.browse(s.browsing,true)),children:'Refresh songs'})})
      ]}),
      s.now&&jsxs('section',{className:'hel-now','aria-label':'Music playback',children:[
        jsx('div',{className:'hel-now-title',children:s.now.title||'Music is stopped'}),
        jsx('div',{className:'hel-now-meta',role:'status',children:`${s.now.artist} · ${s.now.state} · ${clock(s.now.time)} / ${clock(s.now.duration)}`}),
        jsx('p',{className:'hel-now-meta',children:'Native Music audio; no waveform or amplitude data is available. Each chosen track plays once; Next/Previous stay within the selected playlist.'}),
        !own&&s.now.trackId&&jsx('p',{className:'hel-now-meta',children:'Music changed outside Hermes. Choose a listed track to control playback here.'}),
        own&&jsxs('div',{children:[
          jsx('input',{type:'range',className:'hel-range',min:0,max:s.now.duration||0,step:1,value:Math.min(s.now.time,s.now.duration),disabled:s.pending||!selected,'aria-label':'Seek Music track',style:{width:'100%',...rangeFill(s.now.time,s.now.duration)},onChange:e=>invoke(()=>music.control('seek',Number(e.target.value)))}),
          jsxs('div',{className:'hel-buttons',children:[
            jsx('button',{type:'button',className:'hel-control',disabled:s.pending||!selected,onClick:()=>invoke(()=>music.control('previous')),children:'Previous track'}),
            jsx('button',{type:'button',className:'hel-control',disabled:s.pending||!selected,onClick:()=>invoke(()=>music.control(s.now.state==='playing'?'pause':'resume')),children:s.now.state==='playing'?'Pause Music':'Resume Music'}),
            jsx('button',{type:'button',className:'hel-control',disabled:s.pending||!selected,onClick:()=>invoke(()=>music.control('next')),children:'Next track'}),
            jsxs('label',{children:['Music volume ',jsx('input',{type:'range',className:'hel-range hel-vol',style:rangeFill(s.now.volume,100),min:0,max:100,step:1,value:s.now.volume,disabled:s.pending||!selected,'aria-label':'Music volume',onChange:e=>invoke(()=>music.control('volume',Number(e.target.value)))})]})
          ]})
        ]})
      ]})
    ]})
  ]})
}
// BEGIN ADDED PODCAST FEEDS
// Podcast feeds added from the Media page ("Add feed") are kept by this plugin.
// RSS Reader (hermes-rss, a community plugin) keeps its own subscriptions in its
// private IndexedDB and offers no way to add one from outside, so its shows and
// these sit side by side in one list. Network access goes through this plugin's own
// half on the gateway (feeds.py; see download below) and, without it, the road RSS
// Reader's refresh takes: curl, run by the profile's gateway (shell.exec), pinned
// to a public IPv4 address the gateway resolved first; http and https only, no
// credentials, standard ports, 2 MB, 20 seconds, redirects followed one at a time
// and each checked again. Private and local addresses are refused, as RSS Reader
// refuses them. A feed is parsed as XML and only plain text is kept (titles, dates,
// durations, numbers, enclosure and link addresses): nothing from a feed is ever
// inserted as markup, and nothing about an address is logged.
// The app takes in `bytes` of a feed at most. A long show's feed is larger: the gateway may download up to `download` of
// it, and what comes over is its first `bytes`, cut after the last whole episode.
const FEED_LIMITS = { bytes: 2000000, download: 20000000, items: 500, redirects: 4, packed: 2700000, parallel: 4, chunk: 3100, elements: 60000, feeds: 100, stale: 6 * 3600000 }
const ITUNES_NS = 'http://www.itunes.com/dtds/podcast-1.0.dtd'
const FEED_TEXT = {
  private: 'That address is on a private network. Feeds can only come from public web addresses.',
  big: 'That feed is larger than 2 MB, the most Hermes reads.',
  huge: 'That feed is larger than 20 MB, the most Hermes downloads.',
  chat: 'Open a chat first, then try again: Hermes looks through it.',
  noServer: 'No server could be found for that address.',
  apple: 'Apple’s directory did not answer. Try again, or paste a link to the show.',
  slow: 'That address took too long to answer.',
  notFeed: 'That address did not return a feed.',
  unreadable: 'That feed could not be read.',
  noWeb: 'That is not a web address.'
}
const MEDIA_TYPES = { mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', wav: 'audio/wav', webm: 'video/webm' }
class FeedError extends Error {}
function feedFail(message) { throw new FeedError(message) }
function feedMessage(error) { return error instanceof FeedError ? error.message : 'Something went wrong while checking that address.' }

// The address ranges RSS Reader refuses, so this road is no wider than that one.
function publicIPv4(value) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(String(value))
  if (!m) return false
  const [a, b, c, d] = m.slice(1).map(Number)
  if ([a, b, c, d].some(n => n > 255)) return false
  if (a === 0 || a === 10 || a === 127 || a >= 224) return false
  if (a === 100 && b >= 64 && b <= 127) return false
  if (a === 169 && b === 254) return false
  if (a === 172 && b >= 16 && b <= 31) return false
  if (a === 192 && (b === 0 || b === 168 || b === 88 && c === 99)) return false
  if (a === 198 && (b === 18 || b === 19 || b === 51 && c === 100)) return false
  if (a === 203 && b === 0 && c === 113) return false
  return true
}

const OTHER_SCHEMES = ['javascript', 'data', 'file', 'blob', 'about', 'mailto', 'feed', 'ftp', 'chrome', 'hermes-media', 'view-source']
// A typed address, checked before anything leaves the app. A bare "example.com/feed"
// means https.
function feedAddress(raw) {
  const text = String(raw ?? '').trim()
  if (!text) feedFail('Type the address of a feed or a site first.')
  if (text.length > 2048 || /[\s\u0000-\u001f\u007f]/.test(text)) feedFail(FEED_TEXT.noWeb)
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(text)?.[1]?.toLowerCase()
  const explicit = scheme && (text.slice(scheme.length + 1).startsWith('//') || OTHER_SCHEMES.includes(scheme))
  let url
  try { url = new URL(explicit ? text : `https://${text}`) } catch { feedFail(FEED_TEXT.noWeb) }
  if (!['http:', 'https:'].includes(url.protocol)) feedFail('Only http and https addresses can be added.')
  if (url.username || url.password) feedFail('Leave the user name and password out of the address. Hermes does not keep them.')
  const name = url.hostname.toLowerCase()
  if (name.startsWith('[')) feedFail(FEED_TEXT.private)
  if (/^[\d.]+$/.test(name)) { if (!publicIPv4(name)) feedFail(FEED_TEXT.private) }
  else if (!/^[a-z0-9.-]+$/.test(name) || !name.includes('.') || /(^|\.)(localhost|local|internal|lan|home|arpa)$/.test(name)) feedFail(FEED_TEXT.private)
  if (url.port && !['80', '443'].includes(url.port)) feedFail('Use the address without a port number. Only the standard web ports are allowed.')
  url.hash = ''
  return url
}
function webAddress(raw, base) {
  try {
    const url = new URL(String(raw || '').trim(), base)
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password && url.href.length <= 2048 ? url.href : ''
  } catch { return '' }
}
// Two addresses name the same feed when they differ only in http/https, letter case
// of the host, a fragment or a trailing slash.
function sameAddress(a, b) {
  const plain = value => { try { const url = new URL(value); url.hash = ''; if (url.protocol === 'http:') url.protocol = 'https:'; return url.href.replace(/\/+$/, '') } catch { return null } }
  const x = plain(a)
  return x !== null && x === plain(b)
}

const shq = value => `'${String(value).replaceAll("'", "'\\''")}'`
function gatewayMessage(error) {
  const text = String(error?.message || error)
  if (/timed? ?out/i.test(text)) return FEED_TEXT.slow
  if (/blocked/i.test(text)) return 'This Hermes connection refused to download the feed.'
  return 'Hermes could not reach the feed through this connection.'
}
// shell.exec on the profile the app is on. Some gateways want the focused chat's
// session id with it; that is tried only when the bare call is refused for it.
async function feedShell() {
  const profile = host.state.profile.get(), connection = host.state.connectionId?.get() || 'local'
  let routes = []
  try { routes = await host.profileRoutes() } catch {}
  routes = routes.filter(route => route.profile === profile && (route.connectionId || 'local') === connection)
  if (routes.length !== 1) feedFail('Choose one connected Hermes profile, then try again.')
  const route = { ...routes[0] }
  let withSession = false
  const shell = async command => {
    if (host.state.profile.get() !== profile || (host.state.connectionId?.get() || 'local') !== connection) feedFail('The profile changed while the feed was being checked.')
    const send = params => host.requestProfile(route, 'shell.exec', params, 30000)
    const session = () => host.state.focusedSessionId?.get?.() || host.state.activeSessionId?.get?.() || null
    let result
    try { result = await send(withSession && session() ? { command, session_id: session() } : { command }) }
    catch (error) {
      const wantsSession = /invalid[ _]params|extra[ _]forbidden|extra inputs|session/i.test(String(error?.message || error))
      if (wantsSession && !session()) feedFail(FEED_TEXT.chat)
      if (withSession || !wantsSession) feedFail(gatewayMessage(error))
      withSession = true
      try { result = await send({ command, session_id: session() }) } catch (again) { feedFail(gatewayMessage(again)) }
    }
    return { code: Number(result?.code), stdout: String(result?.stdout ?? ''), stderr: String(result?.stderr ?? '') }
  }
  shell.key = JSON.stringify([connection, profile])
  return shell
}
// One private download folder per gateway profile for the session, reused (each
// download replaces the last), as RSS Reader does with its own.
const FEED_FOLDERS = new Map()
async function resolvePublic(name, shell) {
  for (const command of [`dig +short +time=3 +tries=1 A ${shq(name)}`, `getent ahostsv4 ${shq(name)}`]) {
    const out = await shell(command)
    const found = out.code === 0 ? out.stdout.split(/\s+/).filter(token => /^\d{1,3}(\.\d{1,3}){3}$/.test(token)) : []
    if (!found.length) continue
    if (found.some(ip => !publicIPv4(ip))) feedFail(FEED_TEXT.private)
    return found[0]
  }
  feedFail(FEED_TEXT.noServer)
}
// The gateway keeps only the last 4,000 characters of output and blanks anything
// that looks like a secret, so the body comes back gzipped, in base64, a few
// thousand characters at a time, broken into four-letter groups. It is packed once,
// into a file beside the download, which is emptied then.
// Most of a podcast's feed is its show notes, which the list does not use: they are left out before the cut, so that
// 2 MB hold the newest 500 episodes of nearly any show.
const NO_NOTES = 'BEGIN{RS="<";ORS=""}NR==1{print;next}s{if(index($0,"/" s ">")==1){s="";print "<" $0}next}{print "<" $0}/^[^>]*\\/>/{next}match($0,/^(description|content:encoded|itunes:summary)[ >]/){s=substr($0,1,RLENGTH-1)}'
async function readFeedBytes(file, shell, long = false) {
  const box = shq(`${file}.b64`), parallel = long ? FEED_LIMITS.parallel : 1
  const size = await shell(`${long ? `LC_ALL=C awk ${shq(NO_NOTES)} ${shq(file)} | head -c ${FEED_LIMITS.bytes}` : `head -c ${FEED_LIMITS.bytes} ${shq(file)}`} | gzip -cn | base64 | tr -d '\\n' > ${box} && : > ${shq(file)} && wc -c < ${box}`)
  const length = Number(size.stdout.trim())
  if (size.code !== 0 || !Number.isSafeInteger(length) || length < 1) feedFail('That address returned nothing.')
  if (length > FEED_LIMITS.packed) feedFail(FEED_TEXT.big)
  const parts = Array(Math.ceil(length / FEED_LIMITS.chunk))
  let next = 0
  const lane = async () => {
    while (next < parts.length) {
      const at = next++
      const part = await shell(`tail -c +${at * FEED_LIMITS.chunk + 1} ${box} | head -c ${FEED_LIMITS.chunk} | fold -w 4 | tr '\\n' ' '`)
      if (part.code !== 0) { next = parts.length; feedFail('The download came back damaged. Try again.') }
      parts[at] = part.stdout
    }
  }
  await Promise.all(Array.from({ length: parallel }, lane))
  let packed = parts.join('')
  packed = packed.replace(/\s+/g, '')
  if (packed.length !== length || !/^[A-Za-z0-9+/]+={0,2}$/.test(packed)) feedFail('The download came back damaged. Try again.')
  const zipped = Uint8Array.from(atob(packed), char => char.charCodeAt(0))
  let bytes
  try { bytes = new Uint8Array(await new Response(new Blob([zipped]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()) }
  catch { feedFail('The download came back damaged. Try again.') }
  if (bytes.length > FEED_LIMITS.bytes) feedFail(FEED_TEXT.big)
  return bytes
}
// News (below) uses this same road with three additions, none of which loosens a
// check: its own Accept line, If-None-Match / If-Modified-Since from the last answer
// (validated, then single-quoted like every other argument), and the answer's
// ETag and Last-Modified read back through --write-out. A 304 then means "nothing
// new". Called with no options, the command is exactly the podcast one.
const VALID_ETAG = /^(?:W\/)?"[\x21\x23-\x7e]{0,200}"$/
const VALID_HTTP_DATE = /^[A-Z][a-z]{2}, \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT$/
async function fetchFeedBytes(start, shell, options = {}) {
  const conditional = options.conditional || null, validators = !!options.validators
  const most = options.long ? FEED_LIMITS.download : FEED_LIMITS.bytes, tooBig = options.long ? FEED_TEXT.huge : FEED_TEXT.big
  let folder = FEED_FOLDERS.get(shell.key)
  if (!folder) {
    const made = await shell('mktemp -d "${TMPDIR:-/tmp}/pm-feed.XXXXXXXX"')
    folder = made.stdout.trim().replace(/\/{2,}/g, '/')
    if (made.code !== 0 || !/^\/[A-Za-z0-9._/-]*\/pm-feed\.[A-Za-z0-9]{8}$/.test(folder)) feedFail('Hermes could not make a private folder for the download.')
    FEED_FOLDERS.set(shell.key, folder)
  }
  // Fetches run a few at a time, so each takes its own file (news-0, news-1…; see withNewsSlot).
  const file = /^news-\d{1,2}$/.test(options.slot || '') ? `${folder}/${options.slot}` : `${folder}/body`
  let url = start
  for (let hop = 0; hop <= FEED_LIMITS.redirects; hop++) {
    const port = url.port || (url.protocol === 'https:' ? '443' : '80')
    const ip = /^[\d.]+$/.test(url.hostname) ? url.hostname : await resolvePublic(url.hostname, shell)
    const extra = []
    if (conditional?.etag && VALID_ETAG.test(conditional.etag)) extra.push('--header', shq(`If-None-Match: ${conditional.etag}`))
    if (conditional?.lastModified && VALID_HTTP_DATE.test(conditional.lastModified)) extra.push('--header', shq(`If-Modified-Since: ${conditional.lastModified}`))
    const out = await shell([
      'curl --disable --silent --show-error --noproxy', shq('*'), '--proto', shq('=http,https'), '--max-redirs 0 --connect-timeout 8 --max-time 20',
      '--max-filesize', most, '--resolve', shq(`${url.hostname}:${port}:${ip}`), '--user-agent', shq('HermesMedia/1.0'),
      '--header', shq(options.accept || 'Accept: application/rss+xml, application/atom+xml, application/xml, text/xml, text/html, */*'), '--header', shq('Accept-Encoding: identity'), ...extra,
      '--output', shq(file), '--write-out', shq(validators ? '%{http_code} %{size_download} %{redirect_url} %{content_type}\\n%header{etag}\\n%header{last-modified}' : '%{http_code} %{size_download} %{redirect_url} %{content_type}'), '--url', shq(url.href)
    ].join(' '))
    if (out.code === 63) feedFail(tooBig)
    if (out.code === 28) feedFail(FEED_TEXT.slow)
    if (out.code === 23) { FEED_FOLDERS.delete(shell.key); feedFail('Hermes could not write the download. Try again.') }
    if (out.code !== 0) feedFail('That address could not be reached.')
    const lines = out.stdout.split('\n'), status = validators ? lines[0] : out.stdout
    const m = /^(\d{3}) (\d+)(?: (\S*))?(?: (.*))?$/.exec(status.replace(/\s+$/, ''))
    if (!m) feedFail('That address answered in a way Hermes could not read.')
    if (Number(m[2]) > most) feedFail(tooBig)
    if (/^30[12378]$/.test(m[1])) {
      if (!m[3]) feedFail('That address redirects without saying where.')
      let next
      try { next = new URL(m[3], url) } catch { feedFail('That address redirects somewhere Hermes cannot follow.') }
      if (!['http:', 'https:'].includes(next.protocol)) feedFail('That address redirects to something that is not a web page.')
      url = feedAddress(next.href)
      continue
    }
    if (m[1] === '304' && conditional) return { notModified: true, url }
    if (m[1] !== '200') feedFail(`That address answered with error ${m[1]}.`)
    const etag = validators ? (lines[1] || '').trim() : '', lastModified = validators ? (lines[2] || '').trim() : ''
    return { bytes: await readFeedBytes(file, shell, !!options.long), url, type: String(m[4] || '').slice(0, 200),
      ...(validators ? { etag: VALID_ETAG.test(etag) ? etag : '', lastModified: VALID_HTTP_DATE.test(lastModified) ? lastModified : '' } : {}) }
  }
  feedFail('That address redirects too many times.')
}
function decodeFeedText(bytes, type) {
  const head = new TextDecoder('latin1').decode(bytes.slice(0, 400))
  const label = /<\?xml[^>]*encoding=["']([A-Za-z0-9._-]+)/i.exec(head)?.[1] || /charset=["']?([A-Za-z0-9._-]+)/i.exec(type || '')?.[1] || /<meta[^>]+charset=["']?([A-Za-z0-9._-]+)/i.exec(head)?.[1] || 'utf-8'
  try { return new TextDecoder(label).decode(bytes) } catch { return new TextDecoder('utf-8').decode(bytes) }
}
// The first markup after the XML declaration, processing instructions and comments.
function feedStart(text) {
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0
  for (;;) {
    while (i < text.length && /\s/.test(text[i])) i++
    const close = text.startsWith('<?', i) ? '?>' : text.startsWith('<!--', i) ? '-->' : null
    if (!close) return text.slice(i, i + 400)
    const end = text.indexOf(close, i)
    if (end < 0) return ''
    i = end + close.length
  }
}
// The first part of a long feed, ended after its last whole episode so that it can be read as XML.
function endFeed(text) {
  const m = /^<((?:[A-Za-z_][\w.-]*:)?(rss|feed|RDF))[\s>/]/.exec(feedStart(text))
  if (!m) return text
  const last = m[2] === 'feed' ? `</${m[1].replace(/feed$/, 'entry')}>` : '</item>', at = text.lastIndexOf(last)
  if (at < 0) feedFail(FEED_TEXT.unreadable)
  return text.slice(0, at + last.length) + (m[2] === 'rss' ? '</channel>' : '') + `</${m[1]}>`
}
// Titles are text. Atom may declare type="html": its markup is read in an inert
// document (DOMParser runs no scripts and loads nothing) and only the text is kept.
function plainText(node) {
  if (!node) return ''
  let value = node.textContent || ''
  if (/^x?html$/i.test(node.getAttribute?.('type') || '')) value = new DOMParser().parseFromString(`<!doctype html><body>${value}`, 'text/html').body.textContent || ''
  return value.replace(/\s+/g, ' ').trim()
}
function durationSeconds(raw) {
  const text = String(raw || '').trim()
  if (!/^\d{1,7}(?:\.\d+)?$|^\d{1,3}(?::\d{1,2}){1,2}(?:\.\d+)?$/.test(text)) return 0
  const seconds = text.split(':').reduce((total, part) => total * 60 + Number(part), 0)
  return Number.isFinite(seconds) ? Math.min(604800, Math.round(seconds)) : 0
}
const digitsOf = (raw, size) => { const text = String(raw || '').trim(); return new RegExp(`^\\d{1,${size}}$`).test(text) ? String(Number(text)) : '' }
function enclosureOf(entry, base) {
  for (const node of entry.children) {
    const name = node.localName
    if (!(name === 'enclosure' || name === 'link' && node.getAttribute('rel') === 'enclosure' || name === 'content' && /media/i.test(node.prefix || ''))) continue
    const url = webAddress(node.getAttribute('url') || node.getAttribute('href'), base)
    if (!url) continue
    const type = (node.getAttribute('type') || '').toLowerCase().trim().slice(0, 100)
    const ext = /\.([a-z0-9]{2,4})$/i.exec(new URL(url).pathname)?.[1]?.toLowerCase() || ''
    const known = Object.hasOwn(MEDIA_TYPES, ext)
    if (type ? !/^(audio|video)\//.test(type) && !(type === 'application/octet-stream' && known) : !known) continue
    const length = /^\d{1,15}$/.test(node.getAttribute('length') || '') ? Number(node.getAttribute('length')) : null
    return { url, type: /^(audio|video)\//.test(type) ? type : MEDIA_TYPES[ext], length }
  }
  return null
}
// RSS 2.0, RSS 1.0 and Atom, with a podcast's iTunes fields. A page that is HTML
// comes back as { site: true } so its <link rel="alternate"> feeds can be offered.
function parseFeedText(text, base, type = '', cut = false) {
  const start = feedStart(text)
  if (/^<!doctype\s+html|^<html[\s>]/i.test(start)) return { site: true }
  if (/^<!doctype/i.test(start)) feedFail(FEED_TEXT.unreadable)
  const rootName = /^<(?:[A-Za-z_][\w.-]*:)?(rss|feed|RDF)[\s>/]/.exec(start)?.[1]
  if (!rootName) {
    if (/html/i.test(type) || /<(html|head|body|meta|link)[\s>]/i.test(text.slice(0, 4000))) return { site: true }
    feedFail(FEED_TEXT.notFeed)
  }
  const doc = new DOMParser().parseFromString(text, 'application/xml')
  if (doc.getElementsByTagName('parsererror').length) feedFail(FEED_TEXT.unreadable)
  if (doc.getElementsByTagName('*').length > FEED_LIMITS.elements) feedFail('That feed has too much in it to read.')
  const root = doc.documentElement
  const plain = (node, ...names) => [...node.children].find(child => names.includes(child.localName) && !child.prefix)
  const tune = (node, name) => [...node.children].find(child => child.localName === name && (child.namespaceURI === ITUNES_NS || /^itunes:/i.test(child.nodeName)))
  const atom = root.localName === 'feed', rdf = root.localName === 'RDF'
  const channel = atom ? root : plain(root, 'channel') || [...root.children].find(child => child.localName === 'channel')
  if (!channel) feedFail(FEED_TEXT.notFeed)
  const holder = rdf ? root : channel
  const entries = [...holder.children].filter(child => child.localName === (atom ? 'entry' : 'item'))
  const items = [], dateOf = entry => plain(entry, 'pubDate', 'published', 'updated', 'issued') || [...entry.children].find(child => child.localName === 'date')
  // Feeds are written newest first; where one is not, the newest are at its end.
  const dates = [entries[0], entries.at(-1)].map(entry => entry && Date.parse(dateOf(entry)?.textContent?.trim() || '')), rising = dates[0] < dates[1], more = entries.length > FEED_LIMITS.items
  for (const entry of more && rising && !cut ? entries.slice(-FEED_LIMITS.items) : entries.slice(0, FEED_LIMITS.items)) {
    const title = plainText(plain(entry, 'title')).slice(0, 500) || 'Untitled'
    const linkNode = atom ? [...entry.children].find(child => child.localName === 'link' && ['', 'alternate'].includes(child.getAttribute('rel') || '')) : plain(entry, 'link')
    const link = webAddress(atom ? linkNode?.getAttribute('href') : linkNode?.textContent, base)
    const when = Date.parse(dateOf(entry)?.textContent?.trim() || '')
    const key = (plain(entry, 'guid', 'id')?.textContent || '').trim().slice(0, 2048) || link || `${title}\n${Number.isFinite(when) ? when : ''}`
    items.push({ key, title, link, published: Number.isFinite(when) ? new Date(when).toISOString() : null, duration: durationSeconds(tune(entry, 'duration')?.textContent),
      season: digitsOf(tune(entry, 'season')?.textContent, 4), episode: digitsOf(tune(entry, 'episode')?.textContent, 6), media: enclosureOf(entry, base) })
  }
  const title = plainText(plain(channel, 'title')).slice(0, 300) || new URL(base).hostname
  const itunes = !!(tune(channel, 'author') || tune(channel, 'category') || tune(channel, 'image') || tune(channel, 'explicit'))
  // A podcast has audio or video enclosures; one with no episodes yet is known by its iTunes fields.
  return { title, format: atom ? 'Atom' : rdf ? 'RSS 1.0' : `RSS ${/^\d(\.\d+)?$/.test(root.getAttribute('version') || '') ? root.getAttribute('version') : '2.0'}`,
    kind: items.some(item => item.media) || !items.length && itunes ? 'podcast' : 'news', itunes, total: entries.length, items,
    // Which part of the show this is, when it is not all of it; and the show's picture.
    partial: cut && rising ? 'oldest' : cut || more ? 'newest' : '',
    image: webAddress(tune(channel, 'image')?.getAttribute('href') || [...(plain(channel, 'image')?.children || [])].find(child => child.localName === 'url')?.textContent, base) }
}
// A site's own pointers to its feeds, read from an inert document.
function discoverFeeds(text, base) {
  const doc = new DOMParser().parseFromString(text.slice(0, FEED_LIMITS.bytes), 'text/html')
  const found = []
  for (const link of doc.querySelectorAll('link[rel][href]')) {
    if (!link.getAttribute('rel').toLowerCase().split(/\s+/).includes('alternate')) continue
    const type = (link.getAttribute('type') || '').toLowerCase().trim()
    if (!/^application\/(rss|atom)\+xml$/.test(type)) continue
    let url
    try { url = feedAddress(new URL(link.getAttribute('href'), base).href) } catch { continue }
    if (found.some(option => sameAddress(option.url, url.href))) continue
    found.push({ url: url.href, title: (link.getAttribute('title') || '').replace(/\s+/g, ' ').trim().slice(0, 200), type: type.includes('atom') ? 'Atom' : 'RSS' })
    if (found.length >= 8) break
  }
  return found
}
// One public address, downloaded. The plugin's own half on the gateway (feeds.py) does this and nothing else, so it needs no
// chat. Where that is not installed, the road is the gateway's shell, which a current Hermes opens only for an open chat.
const OWN_ERRORS = { address: FEED_TEXT.noWeb, private: FEED_TEXT.private, noServer: FEED_TEXT.noServer, slow: FEED_TEXT.slow, nothing: 'That address returned nothing.',
  redirect: 'That address redirects without saying where.', redirects: 'That address redirects too many times.' }
async function ownFetch(url, { as = 'feed', long = false, conditional = null, validators = false } = {}) {
  let got
  try { got = await host.request('plugin.pm-radio-podcasts.fetch', { url: url.href, as, long, etag: conditional?.etag || '', modified: conditional?.lastModified || '' }) }
  catch (error) {
    if (typeof host.request !== 'function' || /unknown[ _]method|method not found|-32601/i.test(String(error?.message || error))) return null
    feedFail(gatewayMessage(error))
  }
  if (got?.error) feedFail(got.error === 'big' ? long ? FEED_TEXT.huge : FEED_TEXT.big : OWN_ERRORS[got.error] || 'That address could not be reached.')
  if (!Number.isInteger(got?.status)) return null
  const at = feedAddress(got.url)
  if (got.status === 304 && conditional) return { notModified: true, url: at }
  if (got.status !== 200) feedFail(`That address answered with error ${got.status}.`)
  let bytes
  try { bytes = new Uint8Array(await new Response(new Blob([Uint8Array.from(atob(got.body), char => char.charCodeAt(0))]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()) }
  catch { feedFail('The download came back damaged. Try again.') }
  return { bytes, url: at, type: String(got.type || ''), ...(validators ? { etag: String(got.etag || ''), lastModified: String(got.modified || '') } : {}) }
}
async function download(url, options = {}) {
  return await ownFetch(url, options) || withNewsSlot(async slot => fetchFeedBytes(url, await feedShell(), { ...options, slot }))
}
// Fetch an address and say what it is: a feed (parsed), or a page with the feeds it lists.
async function inspectFeedAddress(url) {
  const got = await download(url, { long: true })
  const cut = got.bytes.length >= FEED_LIMITS.bytes, whole = decodeFeedText(got.bytes, got.type), text = cut ? endFeed(whole) : whole
  const parsed = parseFeedText(text, got.url.href, got.type, cut)
  if (parsed.site) return { site: true, url: got.url.href, options: discoverFeeds(text, got.url.href) }
  return { feed: parsed, url: got.url.href }
}

// ── Finding a show. A name goes to Apple's public podcast directory (no account, no key), over the same road as a feed;
// nothing is sent before Return. An Apple link carries the show's number there. The other apps do not say where a feed is.
const CLOSED_LINKS = [['Spotify', /(^|\.)spotify\.(com|link)$/], ['Pocket Casts', /(^|\.)(pca\.st|pocketcasts\.com)$/], ['Overcast', /(^|\.)overcast\.fm$/], ['Amazon Music', /^music\.amazon\./], ['Audible', /(^|\.)audible\.com$/]]
// What was typed: { name }, { apple: number } or { url }. `soft` is a bare word with a dot, which may be a show's name.
function showQuery(raw) {
  const text = String(raw ?? '').replace(/\s+/g, ' ').trim()
  if (!text) feedFail('Type the name of a show first.')
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(text)?.[1]?.toLowerCase()
  const plainly = /^https?:/i.test(text) || !text.includes(' ') && (/^[a-z][a-z0-9+.-]*:(\/\/|\d)/i.test(text) || OTHER_SCHEMES.includes(scheme) || /^[^/]+\.[^/]+\//.test(text) || /^\d+(\.\d+){3}$/.test(text))
  const soft = !plainly && !text.includes(' ') && /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/i.test(text)
  if (!plainly && !soft) return { name: text.slice(0, 200) }
  const url = feedAddress(text), at = url.hostname.toLowerCase()
  const apple = /^(podcasts|itunes)\.apple\.com$/.test(at) ? /\/id(\d{1,15})(?:\/|$)/.exec(url.pathname) : at === 'overcast.fm' ? /^\/itunes(\d{1,15})(?:\/|$)/.exec(url.pathname) : null
  if (apple) return { apple: apple[1] }
  const closed = CLOSED_LINKS.find(([, host]) => host.test(at))
  if (closed) feedFail(`${closed[0]} links do not say where a show’s feed is. Type the show’s name instead.`)
  return { url, ...(soft ? { soft: text } : {}) }
}
async function appleShows({ name, apple }) {
  const url = new URL(apple ? 'https://itunes.apple.com/lookup' : 'https://itunes.apple.com/search')
  const country = /-([A-Z]{2})\b/.exec(navigator.language || '')?.[1]
  url.search = new URLSearchParams(apple ? { id: apple, entity: 'podcast' } : { term: name, media: 'podcast', entity: 'podcast', limit: '12', ...(country ? { country } : {}) })
  let results
  try {
    const got = await download(url, { as: 'json', accept: 'Accept: application/json' })
    results = JSON.parse(new TextDecoder().decode(got.bytes)).results
  } catch (error) { feedFail(error?.message === FEED_TEXT.chat ? FEED_TEXT.chat : FEED_TEXT.apple) }
  const shows = [], words = value => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, 300) : ''
  for (const item of Array.isArray(results) ? results : []) {
    let address
    try { address = feedAddress(item?.feedUrl || '').href } catch { continue }
    if (!words(item.collectionName) || shows.some(show => sameAddress(show.url, address))) continue
    // Only Apple's own picture server, in the size that is shown and kept.
    const art = webAddress(item.artworkUrl100), when = Date.parse(item.releaseDate || '')
    shows.push({ url: address, title: words(item.collectionName), maker: words(item.artistName), count: Number.isSafeInteger(item.trackCount) && item.trackCount > 0 ? item.trackCount : 0, newest: when <= Date.now() ? new Date(when) : null,
      art: /^https:\/\/[a-z0-9-]+\.mzstatic\.com\//.test(art) ? art.replace(/\/\d+x\d+bb\.(jpg|jpeg|png|webp)$/i, '/200x200bb.$1') : '' })
  }
  return shows
}
// A show's picture as it is kept: read once, cut square to 200 px, a few KB. '' where its server does not let it be read.
const ART_KEPT = /^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/
async function smallPicture(address) {
  const url = feedAddress(address)
  if (url.protocol !== 'https:') return ''
  const response = await fetch(url.href, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(20000) })
  if (!response.ok || !/^image\/(png|jpe?g|webp)\b/.test(response.headers.get('content-type') || '') || Number(response.headers.get('content-length')) > 12000000) return ''
  return squarePicture(await response.blob())
}
async function squarePicture(blob) {
  const picture = await createImageBitmap(blob)
  try {
    const side = Math.min(picture.width, picture.height), canvas = document.createElement('canvas'), pen = canvas.getContext('2d')
    canvas.width = canvas.height = 200
    pen.imageSmoothingQuality = 'high'
    pen.drawImage(picture, (picture.width - side) / 2, (picture.height - side) / 2, side, side, 0, 0, 200, 200)
    return canvas.toDataURL('image/webp', .85)
  } finally { picture.close() }
}
function pictureBlob(kept) {
  if (!ART_KEPT.test(kept || '')) return null
  const [head, body] = kept.split(',')
  return new Blob([Uint8Array.from(atob(body), char => char.charCodeAt(0))], { type: head.slice(5, -7) })
}
function feedHash(text) {
  let a = 0x811c9dc5, b = 0x9747b28c
  for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193); b = Math.imul(b ^ c, 0x5bd1e995); b ^= b >>> 15 }
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0')
}
const FEEDS_FILE = 'podcast-feeds.json', FEEDS_PREVIOUS = 'podcast-feeds.previous.json'
const feedItemsFile = id => `podcast-feed-${id}.json`, feedArtFile = id => `podcast-art-${id}.json`
const validFeedRecord = feed => feed && /^f[0-9a-f]{12}$/.test(feed.id) && typeof feed.owner === 'string' && typeof feed.title === 'string' && !!webAddress(feed.url)
const validFeedItem = item => item && typeof item.id === 'string' && item.id.startsWith('pmf:') && typeof item.title === 'string'
// Added feeds live in this plugin's data folder (ctx.files): the list in
// podcast-feeds.json (the copy before the last change in podcast-feeds.previous.json)
// and each feed's episodes in podcast-feed-<id>.json, its picture in podcast-art-<id>.json. Listening progress for their
// episodes is in this plugin's storage under feed-progress.<owner>.<episode id>.
function createFeedStore(ctx) {
  const files = ctx.files
  const state = atom({ loaded: false, feeds: [], items: {}, art: {}, covers: {}, sites: null, stamp: 0, problem: '' })
  const patch = values => state.set({ ...state.get(), ...values, stamp: state.get().stamp + 1 })
  const available = () => typeof files?.readText === 'function' && typeof files?.writeText === 'function'
  let loading = null, queue = Promise.resolve()
  const refreshing = new Set()
  const serial = work => { const next = queue.catch(() => {}).then(work); queue = next; return next }
  const readJson = async name => { const read = await files.readText('data', name); if (!read?.ok) return null; try { return JSON.parse(read.text) } catch { return undefined } }
  const writeJson = async (name, value) => { const wrote = await files.writeText('data', name, JSON.stringify(value)); if (!wrote?.ok) feedFail(wrote?.error === 'unavailable' ? 'This Hermes build cannot keep added feeds.' : 'Hermes could not save the feed. Check free disk space.') }
  function load() {
    if (loading) return loading
    loading = (async () => {
      if (!available()) { patch({ loaded: true, problem: 'This Hermes build cannot keep added feeds.' }); return }
      let data = await readJson(FEEDS_FILE)
      if (data === undefined || data && !Array.isArray(data.feeds)) data = await readJson(FEEDS_PREVIOUS)
      const feeds = Array.isArray(data?.feeds) ? data.feeds.filter(validFeedRecord).slice(0, FEED_LIMITS.feeds) : []
      const items = {}, art = {}
      for (const feed of feeds) {
        const [saved, kept] = await Promise.all([readJson(feedItemsFile(feed.id)), readJson(feedArtFile(feed.id))])
        items[feed.id] = Array.isArray(saved?.items) ? saved.items.filter(validFeedItem).slice(0, FEED_LIMITS.items) : []
        if (ART_KEPT.test(kept?.art || '')) art[feed.id] = kept.art
      }
      patch({ loaded: true, feeds, items, art: { ...state.get().art, ...art } })
    })().catch(() => patch({ loaded: true, problem: 'Added feeds could not be read.' }))
    return loading
  }
  async function saveFeeds(feeds) {
    const before = state.get().feeds
    if (before.length) await writeJson(FEEDS_PREVIOUS, { version: 1, feeds: before }).catch(() => {})
    await writeJson(FEEDS_FILE, { version: 1, feeds })
  }
  const keep = (id, list) => {
    const seen = new Set(), out = []
    for (const item of list) {
      const episode = `pmf:${id}:${feedHash(item.key)}`
      if (seen.has(episode)) continue
      seen.add(episode)
      out.push({ id: episode, title: item.title, link: item.link, published: item.published, duration: item.duration, season: item.season, episode: item.episode, media: item.media })
    }
    return out
  }
  const feedsFor = owner => state.get().feeds.filter(feed => feed.owner === owner)
  // The picture comes after the show, and a show without one is no failure. Apple's is small already; a feed's own may not be.
  async function keepArt(id, addresses) {
    for (const address of addresses) {
      const art = address ? await smallPicture(address).catch(() => '') : ''
      if (!ART_KEPT.test(art) || art.length > 200000) continue
      if (!state.get().feeds.some(feed => feed.id === id)) return
      await writeJson(feedArtFile(id), { version: 1, id, art })
      patch({ art: { ...state.get().art, [id]: art } })
      return
    }
  }
  function add(owner, { url, parsed, art = '' }) {
    return serial(async () => {
      await load()
      if (!available()) feedFail('This Hermes build cannot keep added feeds.')
      if (feedsFor(owner).some(feed => sameAddress(feed.url, url))) feedFail('That feed is already in your shows.')
      if (state.get().feeds.length >= FEED_LIMITS.feeds) feedFail(`Hermes keeps at most ${FEED_LIMITS.feeds} added feeds.`)
      const id = `f${randomUuid().replaceAll('-', '').slice(0, 12)}`, now = new Date().toISOString()
      const items = keep(id, parsed.items)
      await writeJson(feedItemsFile(id), { version: 1, id, items })
      const feed = { id, owner, url: feedAddress(url).href, title: parsed.title, format: parsed.format, total: parsed.total, partial: parsed.partial || '', added: now, refreshed: now, error: '' }
      const feeds = [...state.get().feeds, feed]
      await saveFeeds(feeds)
      patch({ feeds, items: { ...state.get().items, [id]: items } })
      void keepArt(id, [art, parsed.image]).catch(() => {})
      return feed
    })
  }
  function remove(owner, id) {
    return serial(async () => {
      const feeds = state.get().feeds.filter(feed => !(feed.id === id && feed.owner === owner))
      if (feeds.length === state.get().feeds.length) return
      await saveFeeds(feeds)
      // The episode list goes to the Trash, where it can still be found.
      const trashed = await files.trash?.('data', feedItemsFile(id)).catch(() => null)
      if (!trashed?.ok) await files.writeText('data', feedItemsFile(id), JSON.stringify({ version: 1, id, items: [] })).catch(() => {})
      if (state.get().art[id]) await files.trash?.('data', feedArtFile(id)).catch(() => null)
      const items = { ...state.get().items }, art = { ...state.get().art }
      delete items[id]; delete art[id]
      patch({ feeds, items, art })
    })
  }
  async function refresh(owner, id) {
    const feed = feedsFor(owner).find(value => value.id === id)
    if (!feed || refreshing.has(id)) return
    refreshing.add(id)
    patch({})
    let update
    try {
      const found = await inspectFeedAddress(feedAddress(feed.url))
      if (!found.feed) feedFail('That address no longer returns a feed.')
      update = { title: found.feed.title, format: found.feed.format, total: found.feed.total, partial: found.feed.partial, refreshed: new Date().toISOString(), error: '', items: keep(id, found.feed.items) }
    } catch (error) { update = { error: feedMessage(error), refreshed: new Date().toISOString() } }
    finally { refreshing.delete(id) }
    await serial(async () => {
      const { items, ...fields } = update
      if (items) await writeJson(feedItemsFile(id), { version: 1, id, items })
      const feeds = state.get().feeds.map(value => value.id === id ? { ...value, ...fields } : value)
      await saveFeeds(feeds)
      patch({ feeds, ...(items ? { items: { ...state.get().items, [id]: items } } : {}) })
    }).catch(error => patch({ problem: feedMessage(error) }))
  }
  // Sites in Artifacts whose sounds are a show (workbench, site-shows.mjs), under the site's name. Nothing of them is kept
  // here but how far each was heard: the site is asked again whenever the list opens. The newest picture is the cover.
  const sites = () => globalThis.hermesWorkbench?.shows
  let looking = null, wanted = null
  function lookAtSites(owner) {
    if (!sites()) { wanted = owner; return Promise.resolve() }
    wanted = null
    return looking ??= (async () => {
      const shows = await sites().list()
      if (owner !== ownerNow()) return
      patch({ sites: { owner, shows } })
      for (const show of shows) {
        const image = show.episodes.map(one => one.image).find(Boolean), id = `site:${show.file}`
        if (!image || state.get().covers[id] === image) continue
        const picture = await sites()?.picture(show.file, image), kept = picture ? await squarePicture(picture).catch(() => '') : ''
        if (ART_KEPT.test(kept)) patch({ art: { ...state.get().art, [id]: kept }, covers: { ...state.get().covers, [id]: image } })
      }
    })().catch(() => {}).finally(() => { looking = null })
  }
  // Artifacts may start after this plugin; it says when it is there.
  ctx.addEventListener(window, 'hermes:drive-changed', () => { if (wanted && sites()) void lookAtSites(wanted) })
  const kept = name => { const value = ctx.storage.get(name, null); return value && typeof value === 'object' && !Array.isArray(value) ? value : {} }
  // length: heard to the end; 0: begun again; null: no change.
  function keepHeard(id, length) {
    if (length === null) return
    const { [id]: had, ...rest } = kept('site.heard')
    if (!length && !had) return
    ctx.storage.set('site.heard', Object.fromEntries([...(length ? [[id, { duration: length, at: Date.now() }]] : []), ...Object.entries(rest)].slice(0, 1000)))
  }
  function siteProgress(id) {
    const place = kept('site.places')[id], heard = kept('site.heard')[id]
    return place ? { time: Number(place.time) || 0, duration: Number(place.duration) || 0, updatedAt: place.at } : heard ? { time: Number(heard.duration) || 0, duration: Number(heard.duration) || 0, completed: true, updatedAt: heard.at } : null
  }
  function siteRows(owner) {
    const { sites } = state.get()
    return sites?.owner !== owner ? [] : sites.shows.flatMap(show => show.episodes.map(one => { const id = `site:${show.file}:${one.sound}`
      return { id, title: one.title, feed: show.title, feedId: `site:${show.file}`, owned: true, site: { file: show.file, ...one }, isRead: true, season: '', episodeNumber: '', published: one.published, duration: one.duration, progress: siteProgress(id), downloaded: false, video: false, media: null, link: '' } }))
  }
  const siteOf = id => state.get().sites?.shows.find(show => String(id).startsWith(`site:${show.file}:`))?.title || ''
  // Called when the episode list opens: feeds not checked for six hours, one at a time.
  async function refreshStale(owner) {
    void lookAtSites(owner)
    await load()
    for (const feed of feedsFor(owner)) if (!(Date.now() - Date.parse(feed.refreshed || 0) < FEED_LIMITS.stale)) await refresh(owner, feed.id)
  }
  const progressKey = (owner, id) => `feed-progress.${owner}.${id}`
  const progressOf = (owner, id) => { const value = ctx.storage.get(progressKey(owner, id), null); return value && typeof value === 'object' ? value : null }
  function saveProgress(owner, id, value) {
    if (typeof id === 'string' && id.startsWith('site:')) {
      const { [id]: _, ...rest } = kept('site.places')
      ctx.storage.set('site.places', rest)
      keepHeard(id, value.completed ? Number(value.duration) || 1 : 0)
      patch({})
      return
    }
    if (typeof id !== 'string' || !id.startsWith('pmf:') || id.length > 200) return
    const time = Number(value.time), duration = Number(value.duration)
    if (!Number.isFinite(time) || !Number.isFinite(duration) || time < 0 || duration < 0 || time > 604800 || duration > 604800) return
    ctx.storage.set(progressKey(owner, id), { time: Math.min(time, duration || time), duration, completed: !!value.completed, updatedAt: Date.now() })
    patch({})
  }
  function rows(owner) {
    const s = state.get(), out = []
    for (const feed of s.feeds) {
      if (feed.owner !== owner) continue
      for (const item of s.items[feed.id] || []) out.push({ id: item.id, title: item.title, feed: feed.title, feedId: feed.id, owned: true, isRead: true, season: item.season || '', episodeNumber: item.episode || '',
        published: item.published, duration: item.duration || 0, progress: progressOf(owner, item.id), downloaded: false, video: /^video\//.test(item.media?.type || ''), media: item.media, link: item.link })
    }
    return [...out, ...siteRows(owner)]
  }
  return { state, load, add, remove, refresh, refreshStale, lookAtSites, siteOf, keepHeard, touch: () => patch({}), feedsFor, rows, saveProgress, progressOf, isRefreshing: id => refreshing.has(id), inspect: inspectFeedAddress, search: appleShows }
}
// END ADDED PODCAST FEEDS

// BEGIN EPISODE LIST
const LISTEN_STATES = [['all', 'All episodes'], ['unplayed', 'Unplayed'], ['progress', 'In progress'], ['played', 'Played']]
const EPISODE_WINDOW = 80
const ownerNow = () => JSON.stringify([host.state.connectionId.get() || 'local', host.state.profile.get()])
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
// A site's sound comes from the site; every other added episode needs a secure address.
const canPlay = row => !row.owned || !!row.site || !!streamingSource(row.media?.url)
function progressState(row) { const p = row.progress || {}; return p.completed ? 'played' : p.time > 0 ? 'progress' : 'unplayed' }
function episodeDate(row) { const date = row.published ? new Date(row.published) : null; return date && Number.isFinite(date.getTime()) ? date : null }
// One muted line under the title: show (when several are listed), episode, date, time.
function episodeMeta(row, withShow) {
  const p = row.progress || {}, duration = p.duration || row.duration || 0, state = progressState(row), date = episodeDate(row)
  const time = state === 'progress' ? `${clock(p.time)}${duration ? ` of ${clock(duration)}` : ''}` : duration ? clock(duration) : ''
  return [withShow ? row.feed : '', row.episodeNumber ? `Episode ${row.episodeNumber}` : '', date ? date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '',
    time, state === 'played' ? (row.video ? 'Watched' : 'Played') : '', row.downloaded ? 'Downloaded' : '', canPlay(row) ? '' : 'Cannot play here (not https)'].filter(Boolean).join(' · ')
}
const primaryIcon = label => label === 'Pause' ? 'pause' : label === 'Replay' ? 'replay' : label === 'Retry' ? 'retry' : 'play'
function primaryLabel(row, { active, status, pending }) {
  if (pending === row.id) return 'Preparing…'
  if (active?.id === row.id) return status === 'playing' ? 'Pause' : status === 'connecting' ? 'Loading…' : status === 'error' ? 'Retry' : status === 'ended' ? 'Replay' : 'Resume'
  const state = progressState(row)
  return state === 'played' ? 'Replay' : state === 'progress' ? 'Resume' : 'Play'
}
// Plain upright text buttons, for the few actions that read better as words (Remove / Keep,
// Clear filters, Show more). Everything frequent is a line icon (IconAction).
function TextAction({ children, className = '', ...rest }) {
  return jsx('button', { type: 'button', className: `hel-act ${className}`, ...rest, children })
}
// Line icons, 18 px, 1.5 px stroke (2 units in the 24-unit box), round joins.
const ICON = {
  play: 'M8 5.6v12.8L18.5 12z',
  pause: 'M9 5.5v13M15 5.5v13',
  replay: 'M4.6 12a7.4 7.4 0 1 0 2.2-5.3M4.6 4.4v4.1h4.1',
  check: 'm5 12.6 4.4 4.4L19 7.4',
  download: 'M12 4v10M8 10.2l4 4 4-4M4.5 15.5v4h15v-4',
  plus: 'M12 5v14M5 12h14',
  refresh: 'M19.4 11a7.5 7.5 0 0 0-13.6-3.6M4.6 13a7.5 7.5 0 0 0 13.6 3.6M5.4 3.6v4h4M18.6 20.4v-4h-4',
  bin: 'M4.5 7h15M9.5 7V4.5h5V7M6.5 7l.9 12.5h9.2L17.5 7M10 10.8v5.4M14 10.8v5.4',
  latestDown: 'M12 4v12M6.8 10.8 12 16l5.2-5.2M5 20h14',
  latestUp: 'M12 20V8M6.8 13.2 12 8l5.2 5.2M5 4h14',
  close: 'M6.5 6.5l11 11M17.5 6.5l-11 11',
  calendar: 'M4.5 6h15v13.5h-15zM4.5 10h15M8.5 3.5v4M15.5 3.5v4',
  go: 'M5 12h13M12.8 6.5 18.3 12l-5.5 5.5',
  retry: 'M19.4 12a7.4 7.4 0 1 1-2.2-5.3M19.4 4.4v4.1h-4.1',
  // News
  star: 'M12 4.2l2.4 4.9 5.4.8-3.9 3.8.9 5.4L12 16.6l-4.8 2.5.9-5.4-3.9-3.8 5.4-.8z',
  back: 'M19 12H5.5M11 6.5 5.5 12l5.5 5.5',
  up: 'm6.5 14.5 5.5-5.5 5.5 5.5',
  down: 'm6.5 9.5 5.5 5.5 5.5-5.5',
  external: 'M13.5 4.5h6v6M19.5 4.5 11 13M17.5 13.5v6h-13v-13h6',
  unread: 'M12 6.2a5.8 5.8 0 1 0 0 11.6a5.8 5.8 0 1 0 0-11.6',
  checks: 'm3.5 12.5 4 4 8.5-9M12.8 16.2l.4.3 8.3-9',
  more: 'M5 12a1.3 1.3 0 1 0 2.6 0a1.3 1.3 0 1 0-2.6 0M10.7 12a1.3 1.3 0 1 0 2.6 0a1.3 1.3 0 1 0-2.6 0M16.4 12a1.3 1.3 0 1 0 2.6 0a1.3 1.3 0 1 0-2.6 0',
  grip: 'M8.2 6.5a.8.8 0 1 0 1.6 0a.8.8 0 1 0-1.6 0M14.2 6.5a.8.8 0 1 0 1.6 0a.8.8 0 1 0-1.6 0M8.2 12a.8.8 0 1 0 1.6 0a.8.8 0 1 0-1.6 0M14.2 12a.8.8 0 1 0 1.6 0a.8.8 0 1 0-1.6 0M8.2 17.5a.8.8 0 1 0 1.6 0a.8.8 0 1 0-1.6 0M14.2 17.5a.8.8 0 1 0 1.6 0a.8.8 0 1 0-1.6 0',
  pencil: 'M15.2 5.3 18.7 8.8 9 18.5H5.5V15zM13 7.5l3.5 3.5',
  list: 'M9.5 6.5h10M9.5 12h10M9.5 17.5h10M4.6 6.5h.4M4.6 12h.4M4.6 17.5h.4',
  export: 'M12 15V4.5M7.8 8.7 12 4.5l4.2 4.2M4.5 15.5v4h15v-4'
}
function Icon({ name, size = 18 }) {
  return jsx('svg', { className: 'hel-icon-svg', width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, focusable: 'false', children: jsx('path', { d: ICON[name] }) })
}
function IconAction({ icon, label, title = label, className = '', type = 'button', ...rest }) {
  return jsx('button', { type, className: `hel-icon-act ${className}`, 'aria-label': label, title, ...rest, children: jsx(Icon, { name: icon }) })
}
// A borderless select that says what it is by its value; its label is for assistive tech and the tooltip.
function Pick({ label, value, options, onChange }) {
  return jsx('span', { className: 'hel-pick', children: jsx('select', { value, 'aria-label': label, title: label, onChange: event => onChange(event.target.value), children: options.map(([key, text]) => jsx('option', { value: key, children: text }, key)) }) })
}
function selectEpisodes(rows, { query = '', from = '', to = '', state = 'all', order = 'newest', season = '' } = {}) {
  const q = query.trim().toLocaleLowerCase(), start = from ? new Date(`${from}T00:00:00`).getTime() : null, end = to ? new Date(`${to}T23:59:59.999`).getTime() : null
  return rows.filter(row => {
    const date = Date.parse(row.published || '')
    if (season && row.season !== season) return false
    if (q && !(row.title + ' ' + row.feed).toLocaleLowerCase().includes(q)) return false
    if (start !== null && (!Number.isFinite(date) || date < start) || end !== null && (!Number.isFinite(date) || date > end)) return false
    return state === 'all' || state === 'unread' && !row.isRead || state === 'read' && row.isRead || progressState(row) === state
  }).sort((a, b) => { const delta = (Date.parse(b.published) || 0) - (Date.parse(a.published) || 0); return (order === 'oldest' ? -delta : delta) || a.title.localeCompare(b.title) })
}
// One episode. The row itself takes focus (arrow keys move between rows, Enter plays);
// its buttons are in the tab order only while it is the focused row.
// A show's picture, or its first letter where there is none.
function Cover({ art, title, size }) {
  const [broken, setBroken] = useState('')
  return jsx('span', { className: 'hel-cover', 'aria-hidden': true, style: { width: size, height: size, borderRadius: Math.round(size * .2), fontSize: Math.round(size * .5) },
    children: art && broken !== art ? jsx('img', { src: art, alt: '', decoding: 'async', loading: art.startsWith('data:') ? undefined : 'lazy', draggable: false, referrerPolicy: 'no-referrer', onError: () => setBroken(art) }) : [...title.trim()][0]?.toUpperCase() || '' })
}
// One field for a show's name, a link to it, or the address of a feed or a site. What is found stands in rows: plus reads
// the feed and keeps the show, and the same place then plays its newest episode.
function FindShow({ player, owner, rows, onPlay, labelOf, onUse, onAdded, onOpen, onBrought, onClose, onNews }) {
  const [text, setText] = useState(''), [phase, setPhase] = useState({ step: 'edit' }), [work, setWork] = useState({}), input = useRef(null), file = useRef(null), run = useRef(0), alive = useRef(true)
  const feeds = player.feeds, store = useValue(feeds.state)
  useEffect(() => {
    alive.current = true
    // Not away from the page's tabs while the arrow keys move along them.
    if (!document.activeElement?.matches?.('[role=tab]:focus-visible')) input.current?.focus({ preventScroll: true })
    return () => { alive.current = false; run.current++ }
  }, [])
  const mine = store.feeds.filter(feed => feed.owner === owner), keptOf = url => mine.find(feed => sameAddress(feed.url, url))
  const fail = message => setPhase({ step: 'error', message })
  const byName = async (query, token) => {
    setPhase({ step: 'looking', what: query.apple ? 'the show' : `“${query.name}”` })
    const shows = await feeds.search(query)
    if (token !== run.current) return
    setWork({})
    if (shows.length) setPhase({ step: 'found', shows }); else fail(query.apple ? 'Apple does not say where that show’s feed is. Try its name.' : `No show found for “${query.name}”. Check the spelling, or paste a link to it.`)
  }
  const look = async raw => {
    const token = ++run.current
    let query
    try {
      query = showQuery(raw)
      if (!query.url) { await byName(query, token); return }
      const { url } = query, had = keptOf(url.href)
      if (had) { setWork({}); setPhase({ step: 'found', shows: [{ url: had.url, title: had.title, maker: '', count: had.total, newest: null, art: '' }] }); return }
      setPhase({ step: 'looking', what: url.hostname })
      const found = await feeds.inspect(url)
      if (token !== run.current) return
      if (found.site) { found.options.length ? setPhase({ step: 'choose', options: found.options, host: url.hostname }) : fail('That page does not point to any feed.'); return }
      if (found.feed.kind !== 'podcast') { setPhase({ step: 'news', feed: found.feed, url: url.href }); return }
      if (keptOf(found.url) || mine.some(feed => feed.title.trim().toLowerCase() === found.feed.title.trim().toLowerCase())) { fail(`“${found.feed.title}” is already in your shows.`); return }
      setWork({})
      // The address of a feed says which show is meant: it is added, and its episodes come up. A name still asks which.
      const show = { url: url.href, title: found.feed.title, maker: '', count: found.feed.total, newest: null, art: '', parsed: found.feed }
      setPhase({ step: 'found', shows: [show] })
      if (await add(show) && token === run.current) onOpen()
    } catch (error) {
      if (token !== run.current) return
      // "vox.com" may be a site or a show's name.
      if (query?.soft && error?.message === FEED_TEXT.noServer) { try { await byName({ name: query.soft }, token) } catch (again) { if (token === run.current) fail(feedMessage(again)) } return }
      fail(feedMessage(error))
    }
  }
  const add = async show => {
    if (work[show.url]?.busy) return
    const tell = value => { if (alive.current) setWork(old => ({ ...old, [show.url]: value })) }
    tell({ busy: true })
    try {
      const parsed = show.parsed || (await feeds.inspect(feedAddress(show.url))).feed
      if (parsed?.kind !== 'podcast') feedFail('Nothing to listen to was found at this show’s address.')
      const record = await feeds.add(owner, { url: show.url, parsed, art: show.art })
      tell({}); onAdded(record); return record
    } catch (error) { tell({ error: feedMessage(error) }) }
  }
  // A news feed goes to News, this plugin's own reader, which reads it with its text.
  const toNews = async () => {
    const token = ++run.current, { url } = phase
    if (player.news.feedsFor(owner).some(feed => sameAddress(feed.url, url))) { fail('That feed is already in News.'); return }
    setPhase({ step: 'looking', what: phase.feed.title })
    try {
      const news = await player.news.inspect(feedAddress(url))
      if (!news.feed) feedFail('That feed could not be read as news.')
      const record = await player.news.add(owner, { url, parsed: news.feed, etag: news.etag, lastModified: news.lastModified }); if (token === run.current) onNews?.(record)
    } catch (error) { if (token === run.current) fail(feedMessage(error)) }
  }
  // A list another app exported: three shows at a time, none started once this is closed.
  const bring = async picked => {
    if (!picked) return
    onUse()
    const token = ++run.current, failed = [], added = []
    let news = 0, had = 0, done = 0, next = 0
    try {
      if (picked.size > NEWS_LIMITS.opmlBytes) feedFail('That OPML file is larger than 1 MB, the most Hermes reads.')
      const list = parseOpml(await picked.text()), going = () => token === run.current
      const lane = async () => {
        while (going() && next < list.feeds.length) {
          const { url, title } = list.feeds[next++]
          setPhase({ step: 'bringing', done, total: list.feeds.length })
          if (feeds.feedsFor(owner).some(feed => sameAddress(feed.url, url))) had++
          else try {
            const found = await feeds.inspect(feedAddress(url))
            if (!going()) return
            if (found.feed?.kind === 'podcast') added.push(await feeds.add(owner, { url, parsed: found.feed }))
            else if (found.feed) news++
            else failed.push(title || url)
          } catch (error) {
            if (error?.message === FEED_TEXT.chat) { next = list.feeds.length; throw error }
            failed.push(title || url)
          }
          done++
          if (going()) setPhase({ step: 'bringing', done, total: list.feeds.length })
        }
      }
      await Promise.all([lane(), lane(), lane()])
      if (!going()) return
      failed.push(...list.refused.map(one => one.address))
      const line = [added.length ? `Brought over ${plural(added.length, 'show')}.` : 'No shows were brought over.', had ? `${had} already here.` : '', news ? `${plural(news, 'news feed')} left out.` : '',
        failed.length ? `${failed.length} could not be read: ${failed.slice(0, 3).join(', ')}${failed.length > 3 ? ` and ${failed.length - 3} more` : ''}.` : ''].filter(Boolean).join(' ')
      if (added.length) onBrought(line); else fail(line)
    } catch (error) { if (token === run.current) fail(feedMessage(error)) }
  }
  const busy = phase.step === 'looking' || phase.step === 'bringing', clear = () => { run.current++; setText(''); setPhase({ step: 'edit' }); input.current?.focus() }
  const line = phase.step === 'looking' ? `Looking for ${phase.what}…`
    : phase.step === 'bringing' ? `Reading your shows, ${phase.done} of ${phase.total}…`
    : phase.step === 'choose' ? `${phase.host} lists ${plural(phase.options.length, 'feed')}. Choose one:`
    : phase.step === 'news' ? `${phase.feed.title} is a news feed with ${plural(phase.feed.total, 'article')}. News feeds are read under News.`
    : phase.step === 'error' ? phase.message
    : phase.step === 'found' ? '' : store.problem || 'Looks in Apple’s podcast directory. No account needed.'
  const showRow = show => {
    const kept = keptOf(show.url), now = work[show.url] || {}, art = kept && store.art[kept.id] || show.art
    let newest = null
    if (kept) for (const row of rows) if (row.feedId === kept.id && (!newest || (Date.parse(row.published) || 0) > (Date.parse(newest.published) || 0))) newest = row
    const label = newest && labelOf(newest), length = newest && left(newest)
    return jsxs('li', { className: 'hel-found', children: [
      jsx(Cover, { art, title: show.title, size: 56 }),
      jsxs('div', { className: 'hel-found-copy', children: [
        jsx('span', { className: 'hel-found-name', children: show.title }),
        kept ? jsxs('span', { className: 'hel-found-meta', role: 'status', children: [jsx('span', { className: 'hel-found-done', children: 'Added.' }), newest ? ` Newest: ${newest.title}${length ? `, ${length}` : ''}` : ' No episodes yet.'] })
          : now.error ? jsx('span', { className: 'hel-found-meta hel-found-done', role: 'alert', children: now.error })
          : jsx('span', { className: 'hel-found-meta', children: now.busy ? 'Adding…' : [show.maker, show.count || show.parsed ? plural(show.count, 'episode') : '', show.newest ? `newest ${show.newest.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(show.newest.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) })}` : ''].filter(Boolean).join(' · ') })
      ] }),
      newest ? jsx(IconAction, { className: 'hel-found-play', icon: primaryIcon(label), label: `${label.replace('…', '')} ${newest.title}`, title: label, disabled: !streamingSource(newest.media?.url), onClick: () => onPlay(newest) })
        : !kept && jsx(IconAction, { icon: now.busy ? 'refresh' : now.error ? 'retry' : 'plus', className: now.busy ? 'hel-spin' : '', label: `Add ${show.title}`, title: now.error ? 'Try again' : 'Add', 'aria-busy': now.busy || undefined, onClick: () => void add(show) })
    ] }, show.url)
  }
  return jsxs('section', { className: 'hel-find', 'aria-label': 'Find a show', 'data-step': phase.step, onKeyDown: event => { if (event.key !== 'Escape') return; if (onClose) { event.preventDefault(); event.stopPropagation(); onClose() } else if (text) { event.preventDefault(); clear() } }, children: [
    jsx('header', { className: 'hel-show', children: jsx('h2', { className: 'hel-show-title', children: 'Find a show' }) }),
    jsxs('form', { className: 'hel-searchrow hel-findrow', noValidate: true, onSubmit: event => { event.preventDefault(); if (!busy) void look(text) }, children: [
      jsx(Glyph, { d: GLYPHS.search, size: 16, width: 1.8 }),
      jsx('input', { ref: input, type: 'text', autoComplete: 'off', spellCheck: false, value: text, placeholder: 'A show’s name, or a link to it', 'aria-label': 'Find a show', onChange: event => { onUse(); setText(event.target.value); if (phase.step === 'error' || busy && phase.step !== 'bringing') { run.current++; setPhase({ step: 'edit' }) } } }),
      onClose ? jsx(IconAction, { icon: 'close', label: 'Done', onClick: onClose }) : text && jsx(IconAction, { icon: 'close', label: 'Clear', onClick: clear })
    ] }),
    line && jsxs('p', { className: 'hel-findline', role: phase.step === 'error' ? 'alert' : 'status', children: [line, phase.step === 'news' && ' ', phase.step === 'news' && (onNews ? jsx(TextAction, { onClick: toNews, children: 'Add to News' }) : jsx(TextAction, { onClick: () => host.navigate('/media?tab=podcasts&view=news'), children: 'Open News' }))] }),
    phase.step === 'found' && jsx('ul', { className: 'hel-foundlist', 'aria-label': `${plural(phase.shows.length, 'show')} found`, children: phase.shows.map(showRow) }),
    phase.step === 'choose' && jsx('ul', { className: 'hel-addoptions', children: phase.options.map(option => jsx('li', { children: jsxs('button', { type: 'button', className: 'hel-addoption', onClick: () => { setText(option.url); void look(option.url) }, children: [
      jsx('span', { children: option.title || option.type + ' feed' }), jsx('small', { children: `${option.type} · ${option.url}` })
    ] }) }, option.url)) }),
    ['edit', 'error'].includes(phase.step) && jsxs('div', { className: 'hel-bring', children: [
      jsxs('button', { type: 'button', className: 'hel-bring-act', 'aria-describedby': 'hel-bring-how', onClick: () => file.current?.click(), children: [jsx(Icon, { name: 'download', size: 16 }), jsx('span', { children: 'Bring your shows from another app' })] }),
      jsx('p', { className: 'hel-bring-how', id: 'hel-bring-how', children: 'With the list it exports, an OPML file. RSS Reader can make one too.' })
    ] }),
    jsx('input', { ref: file, type: 'file', accept: '.opml,.xml,text/x-opml,text/xml,application/xml', hidden: true, 'aria-label': 'OPML file', onChange: event => { const picked = event.target.files?.[0]; event.target.value = ''; void bring(picked) } })
  ] })
}
async function playRow(player, owner, row, { restart = false, presentation } = {}) {
  if (!row.owned) { await libraryRequest('play', owner, { id: row.id, restart, presentation }); return }
  if (row.site) {
    const shows = globalThis.hermesWorkbench?.shows
    if (!shows) throw Error('This comes from Artifacts, which is not ready yet. Try again in a moment.')
    const { file, sound, title, image } = row.site
    try { await shows.play(file, { sound, title, image, at: restart || row.progress?.completed ? 0 : row.progress?.time || 0 }) } catch { throw Error('This episode could not be played.') }
    return
  }
  const src = streamingSource(row.media?.url)
  if (!src) throw Error('This episode is not on a secure (https) address, so it cannot play here.')
  const saved = row.progress
  if (!player.playEpisode({ owner, id: row.id, title: row.title, show: row.feed, picture: pictureBlob(player.feeds.state.get().art[row.feedId]), source: row.link, src, mediaType: row.media.type, resumeAt: restart || saved?.completed ? 0 : saved?.time || 0, presentation })) throw Error('This episode could not be played.')
}
// ── Podcasts.
function PageSearch({ label, placeholder, value, onChange }) {
  return jsxs('label', { className: 'hel-searchrow rd-find', children: [jsx(Glyph, { d: GLYPHS.search, size: 14, width: 1.8 }), jsx('input', { className: 'hel-search', type: 'search', placeholder, 'aria-label': label, title: label, value, onChange: event => onChange(event.target.value) })] })
}
const spoken = seconds => { const all = Math.max(1, Math.round(seconds / 60)), h = Math.floor(all / 60); return h ? [`${h} hr`, all % 60 ? `${all % 60} min` : ''].filter(Boolean).join(' ') : `${all} min` }
// How long it is, or how much of it is left.
function howLong(row) {
  const p = row.progress || {}, duration = p.duration || row.duration || 0
  return progressState(row) === 'progress' && duration > p.time ? `${spoken(duration - p.time)} left` : duration ? spoken(duration) : ''
}
const shortDay = date => date ? date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(date.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) }) : ''
// The episode that is on, else the one listened to last, else the newest not yet played.
function PodcastAir({ player, ctx, small = false, episode, row, label, busy, onPlay }) {
  const status = useValue(player.status), live = useValue(player.position), video = useRef(null)
  useEffect(() => episode && !small ? player.mountVideo(video.current) : undefined, [player, episode, small])
  const saved = row?.progress || {}, at = episode ? live : { time: saved.completed ? 0 : saved.time || 0, duration: saved.duration || row.duration || 0 }
  const playing = episode && status === 'playing', loading = busy || episode && status === 'connecting', failed = episode && status === 'error', verb = failed ? 'Try again' : playing || loading ? 'Pause' : label
  const title = episode ? episode.title : row.title, show = episode ? episode.show || row?.feed : row.feed, source = httpsUrl(episode ? episode.source : row.link), far = at.duration - at.time
  const under = failed ? 'This episode stopped. Press play to try again.' : episode && status === 'elsewhere' ? 'Playing in another window' : [show, at.duration > 0 && far > 0 ? `${spoken(far)}${at.time > 0 ? ' left' : ''}` : ''].filter(Boolean).join(', ')
  const skip = (by, d, name) => jsx('button', { type: 'button', className: `hel-icon-act rd-skip${episode?.whole ? ' rd-solid' : ''}`, disabled: !episode || !at.duration, 'aria-label': name, title: name, onClick: () => episode.whole ? player.skip(by) : player.seek(player.position.get().time + by), children: jsx('svg', { viewBox: '0 0 24 24', 'aria-hidden': true, focusable: 'false', children: jsx('path', { d }) }) })
  return jsxs('div', { children: [
    jsxs('section', { className: 'rd-air rd-pod', 'aria-label': episode ? 'Now playing' : 'Up next', 'data-episode-status': episode ? status : 'resting', children: [
      jsx('button', { type: 'button', className: 'rd-go', 'aria-label': `${verb} ${title}`, title: verb, disabled: busy, onClick: () => episode ? player.toggle() : onPlay(), children: loading ? jsx(GlyphSpinner, { ariaLabel: 'Loading' }) : jsx(RadioSign, { d: playing ? 'pause' : 'play' }) }),
      jsxs('div', { className: 'rd-name', children: [
        jsx('h2', { title, children: source ? jsx('button', { type: 'button', 'aria-label': `${title}, open its page`, onClick: () => void ctx.os.openExternal(source), children: title }) : jsx('span', { children: title }) }),
        jsx('p', { className: 'rd-song', role: 'status', children: under })
      ] }),
      !small && jsxs('div', { className: 'rd-sound', children: [jsx(Meter, { player, live: playing }), jsxs('div', { className: 'rd-seek', children: [
        jsx('span', { children: clock(at.time) }),
        jsx('input', { type: 'range', className: 'hel-range', style: rangeFill(at.time, at.duration), min: 0, max: at.duration || 0, step: 1, value: Math.min(at.time, at.duration || 0), disabled: !episode || !at.duration, 'aria-label': 'Place in the episode', 'aria-valuetext': `${clock(at.time)} of ${clock(at.duration)}`, onChange: event => player.seek(Number(event.target.value)) }),
        jsx('span', { children: at.duration ? `-${clock(far)}` : '' })
      ] })] }),
      !small && jsxs('div', { className: 'rd-side', children: episode?.whole ? [skip(-1, SKIP.previous, 'Previous song'), skip(1, SKIP.next, 'Next song')] : [skip(-15, SKIP.back, 'Back 15 seconds'), skip(30, SKIP.ahead, 'Ahead 30 seconds')] })
    ] }),
    !small && jsx('div', { ref: video, className: 'rd-video' })
  ] })
}
// One line an episode. The line plays it; marking and downloading stand over its length and day while it is pointed at.
function EpisodeLine({ row, index, withShow, focused, current, label, busy, onPlay, onMark, onDownload, downloadLabel = '', onFocus }) {
  const state = progressState(row), tab = focused ? 0 : -1, playable = canPlay(row), waiting = label === 'Preparing…' || label === 'Loading…'
  const note = [withShow ? row.feed : row.episodeNumber ? `Episode ${row.episodeNumber}` : '', row.downloaded ? 'Downloaded' : '', playable ? '' : 'Cannot play here (not https)'].filter(Boolean).join(', ')
  return jsxs('li', { className: 'rd-row', 'data-ep-index': index, 'data-state': state, 'data-on': current, tabIndex: tab, 'aria-label': `${row.title}. ${episodeMeta(row, withShow)}`, onFocus, children: [
    jsxs('button', { type: 'button', className: 'rd-open', tabIndex: tab, disabled: busy || !playable, title: row.title, 'aria-label': `${label.replace('…', '')} ${row.title}`.replace(/\s+/g, ' '), 'aria-busy': waiting || undefined, onClick: onPlay, children: [
      jsx('span', { className: 'rd-mark', children: waiting ? jsx(GlyphSpinner, { ariaLabel: label }) : state === 'played' && !current ? jsx(Icon, { name: 'check' }) : jsx(RadioSign, { d: label === 'Pause' ? 'pause' : 'play' }) }),
      jsx('b', { children: row.title }), note && jsx('span', { children: note })
    ] }),
    jsx('span', { className: 'rd-fact rd-long', 'data-begun': state === 'progress' ? '' : undefined, children: howLong(row) }),
    jsx('span', { className: 'rd-fact rd-day', children: shortDay(episodeDate(row)) }),
    jsxs('div', { className: 'rd-more', children: [
      onDownload && jsx(IconAction, { icon: 'download', tabIndex: tab, disabled: busy || !!downloadLabel, onClick: onDownload, label: downloadLabel ? `${downloadLabel} ${row.title}` : `Download ${row.title}`, title: downloadLabel || 'Download' }),
      jsx(IconAction, { icon: state === 'played' ? 'unread' : 'check', tabIndex: tab, disabled: busy, onClick: onMark, label: state === 'played' ? `Mark ${row.title} as unplayed` : `Mark ${row.title} as played`, title: state === 'played' ? 'Mark unplayed' : 'Mark played' })
    ] })
  ] })
}
// The shows the episodes are of, and those added that have none yet.
function showsOf(rows, feeds) {
  const shows = [], byId = new Map()
  for (const row of rows) {
    let entry = byId.get(row.feedId)
    if (!entry) { entry = { id: row.feedId, title: row.feed || 'Podcast', owned: !!row.owned, count: 0, unplayed: 0 }; byId.set(row.feedId, entry); shows.push(entry) }
    entry.count++
    if (progressState(row) === 'unplayed') entry.unplayed++
  }
  for (const feed of feeds) if (!byId.has(feed.id)) { const entry = { id: feed.id, title: feed.title, owned: true, count: 0, unplayed: 0 }; byId.set(feed.id, entry); shows.push(entry) }
  return shows
}
const latestBegun = rows => rows.filter(row => progressState(row) === 'progress' && canPlay(row)).sort((a, b) => (b.progress?.updatedAt || b.progress?.at || 0) - (a.progress?.updatedAt || a.progress?.at || 0))[0]
const left = row => { const p = row.progress || {}; return p.time > 0 && p.duration > p.time ? `${Math.max(1, Math.round((p.duration - p.time) / 60))} min left` : row.duration ? `${Math.max(1, Math.round(row.duration / 60))} min` : '' }
// A show's page, set like a playlist's: its cover and name, the episode of it that is on, and what to play of it next.
function ShowTop({ player, small, show, art, on, next, label, busy, onPlay }) {
  const video = useRef(null)
  useEffect(() => on && !small ? player.mountVideo(video.current) : undefined, [player, on, small])
  const verb = label.replace('…', '')
  return jsxs('div', { children: [
    jsxs('section', { className: 'pl-top', 'aria-label': 'Show', children: [
      jsx('span', { className: 'pl-cover', children: jsx(Cover, { art, title: show.title, size: 148 }) }),
      jsxs('div', { children: [jsx('h2', { title: show.title, children: show.title }), jsx('p', { children: [plural(show.count, 'episode'), show.unplayed > 0 && show.unplayed < show.count ? `${show.unplayed} unplayed` : ''].filter(Boolean).join(', ') }), on && jsx(SongNow, { player, song: { title: on.title }, place: 'Place in the episode', skips: !small })] }),
      next && jsx('div', { className: 'pl-act', children: jsx('button', { type: 'button', className: 'pl-open', disabled: busy, title: `${verb} ${next.title}`, 'aria-label': `${verb} ${next.title}`, onClick: onPlay, children: verb }) })
    ] }),
    !small && jsx('div', { ref: video, className: 'rd-video' })
  ] })
}
function EpisodesView({ player, ctx, owner, embedded, rows, shows, list, selectedFeed, setSelectedFeed, query, setQuery, season, setSeason, onNews }) {
  const [listen, setListen] = useState('all'), [orders, setOrders] = useState({}), [from, setFrom] = useState(''), [to, setTo] = useState(''), [datesOpen, setDatesOpen] = useState(false)
  const [panel, setPanel] = useState(null), [pending, setPending] = useState(null), [downloading, setDownloading] = useState(null), [error, setError] = useState(''), [notice, setNotice] = useState('')
  const [range, setRange] = useState({ start: 0, end: EPISODE_WINDOW }), [focus, setFocus] = useState(-1)
  const active = useValue(player.episode), status = useValue(player.status)
  const listRef = useRef(null), moreRef = useRef(null), wantFocus = useRef(null), mounted = useRef(true)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  const current = () => mounted.current && owner === ownerNow()
  const single = selectedFeed || (shows.length === 1 ? shows[0].id : null)
  const show = shows.find(value => value.id === single) || null
  const feed = show?.owned ? player.feeds.feedsFor(owner).find(value => value.id === show.id) : null
  const scoped = rows.filter(row => !selectedFeed || row.feedId === selectedFeed)
  const sortKey = single || '__all__', order = orders[sortKey] || (/^stone choir$/i.test(show?.title?.trim() || '') ? 'oldest' : 'newest')
  const seasons = [...new Set(scoped.map(row => row.season).filter(Boolean))].sort((a, b) => Number(a) - Number(b))
  const visible = selectEpisodes(scoped, { query, from, to, state: listen, order, season })
  const filtered = Boolean(query || from || to || season || listen !== 'all')
  const withShow = !single
  const filterKey = [owner, selectedFeed, query, from, to, season, listen, order].join('\u0001')
  useEffect(() => { setRange({ start: 0, end: EPISODE_WINDOW }); setFocus(-1) }, [filterKey])
  useEffect(() => { setPanel(null) }, [selectedFeed])
  // One show alone: its page. Back again, the keyboard stands on the show it left.
  const alone = selectedFeed ? show : null
  const root = useRef(null), leftShow = useRef(null), aloneId = alone?.id
  useEffect(() => {
    if (aloneId) { leftShow.current = aloneId; if (root.current?.getBoundingClientRect().top < 0) root.current.scrollIntoView({ block: 'start' }); root.current?.querySelector('.pl-back')?.focus({ preventScroll: true }); return }
    const id = leftShow.current
    leftShow.current = null
    if (id) [...root.current?.querySelectorAll('[data-show]') || []].find(node => node.dataset.show === id)?.focus()
  }, [aloneId])
  useEffect(() => { if (!notice) return; const timer = setTimeout(() => setNotice(''), 8000); return () => clearTimeout(timer) }, [notice])
  // More rows as the end of the list comes near.
  const end = Math.min(range.end, visible.length)
  useEffect(() => {
    const node = moreRef.current
    if (!node || typeof IntersectionObserver !== 'function') return
    const observer = new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) setRange(value => ({ ...value, end: value.end + EPISODE_WINDOW })) }, { rootMargin: '600px 0px' })
    observer.observe(node)
    return () => observer.disconnect()
  }, [end, visible.length])
  useEffect(() => {
    if (wantFocus.current === null) return
    const node = listRef.current?.querySelector(`[data-ep-index="${wantFocus.current}"]`)
    if (!node) return
    wantFocus.current = null
    node.focus({ preventScroll: true })
    node.scrollIntoView({ block: 'nearest' })
  })
  const focusIndex = index => {
    const target = Math.max(0, Math.min(visible.length - 1, index))
    if (target < range.start || target >= range.end) setRange(value => ({ start: Math.min(value.start, Math.max(0, target - EPISODE_WINDOW / 2)), end: Math.max(value.end, target + EPISODE_WINDOW / 2) }))
    setFocus(target)
    wantFocus.current = target
  }
  const clearFilters = () => { setQuery(''); setFrom(''); setTo(''); setListen('all'); setSeason('') }
  const play = async row => {
    if (pending) return
    if (active?.id === row.id && ['playing', 'paused', 'connecting'].includes(status)) { player.toggle(); return }
    setPending(row.id); setError('')
    const restart = progressState(row) === 'played' || active?.id === row.id && status === 'ended'
    try { await playRow(player, owner, row, { restart, presentation: embedded ? 'media' : undefined }) } catch (e) { if (current()) setError(e.message) }
    finally { if (current()) setPending(null) }
  }
  const mark = async row => {
    if (pending) return
    const played = progressState(row) === 'played'
    if (active?.id === row.id) player.stop()
    if (row.owned) { const p = row.progress || {}, duration = p.duration || row.duration || 0; player.feeds.saveProgress(owner, row.id, { time: played ? 0 : duration || p.time || 0, duration, completed: !played }); return }
    setPending(row.id); setError('')
    try { await libraryRequest('mark', owner, { id: row.id, completed: !played }); if (current()) await list.refetch() }
    catch (e) { if (current()) setError(e.message) }
    finally { if (current()) setPending(null) }
  }
  const download = async row => {
    if (downloading) return
    setDownloading(row.id); setError('')
    // Explicit offline action: RSS Reader starts or reuses the backend job. Playback is untouched.
    try { await libraryRequest('download', owner, { id: row.id }); if (current()) await list.refetch() }
    catch (e) { if (current()) setError(e.message) }
    finally { if (current()) setDownloading(null) }
  }
  const refresh = () => { void list.refetch(); void player.feeds.lookAtSites(owner); for (const value of player.feeds.feedsFor(owner)) if (!selectedFeed || value.id === selectedFeed) void player.feeds.refresh(owner, value.id) }
  const onKeyDown = event => {
    const node = event.target.closest?.('[data-ep-index]')
    if (!node || !listRef.current?.contains(node)) return
    const index = Number(node.dataset.epIndex), onRow = event.target === node
    if (event.key === 'ArrowDown') focusIndex(index + 1)
    else if (event.key === 'ArrowUp') focusIndex(index - 1)
    else if (event.key === 'Home' && onRow) focusIndex(0)
    else if (event.key === 'End' && onRow) focusIndex(visible.length - 1)
    else if (event.key === 'Enter' && onRow) { const row = visible[index]; if (row) void play(row) }
    else return
    event.preventDefault()
  }
  const roving = focus >= 0 && focus < visible.length ? focus : Math.max(0, visible.findIndex(row => row.id === active?.id))
  // Downloaded rows say so in their meta line and offer no Download; added feeds have no download service.
  const rowProps = (row, index) => ({ row, index, withShow, focused: index === roving, current: active?.id === row.id,
    label: primaryLabel(row, { active, status, pending }), busy: !!pending, onFocus: event => { if (event.target === event.currentTarget) setFocus(index) },
    onPlay: () => play(row), onMark: () => mark(row), onDownload: row.owned || row.downloaded ? null : () => download(row),
    downloadLabel: downloading === row.id ? 'Downloading…' : '' })
  const loading = list.isLoading && !rows.length
  const canJump = order === 'oldest' && visible.length > 40 && !filtered
  const jump = () => { setRange({ start: Math.max(0, visible.length - EPISODE_WINDOW), end: visible.length }); setFocus(visible.length - 1); wantFocus.current = visible.length - 1 }
  const searchLabel = show ? `Search episode titles in ${show.title}` : 'Search episode titles and show names'
  // With no shows the page is the field to find one, at once: RSS Reader may never answer. Once
  // used it stays, also when the first show is in.
  const kept = player.feeds.state.get(), finding = panel === 'add' || !shows.length && kept.loaded, lastAdded = useRef(null)
  const stopFinding = () => { setPanel(null); if (lastAdded.current) { setSelectedFeed(lastAdded.current); setSeason(''); lastAdded.current = null } }
  const emptyLine = loading ? jsx('p', { className: 'hel-empty', role: 'status', children: 'Loading episodes…' })
    : !shows.length ? null
    : !scoped.length ? jsx('p', { className: 'hel-empty', children: feed?.error ? `${show.title} could not be refreshed. ${feed.error}` : player.feeds.isRefreshing(single) ? `Fetching episodes of ${show.title}…` : 'This show has no episodes yet.' })
    : !visible.length ? jsxs('p', { className: 'hel-empty', children: ['No episodes match these filters. ', jsx(TextAction, { onClick: clearFilters, children: 'Clear filters' })] })
    : null
  if (selectedFeed && !show && (list.isLoading || !kept.loaded)) return jsx('div', { className: 'rd', children: jsx('p', { className: 'rd-note', role: 'status', children: 'Loading episodes…' }) })
  if (finding) return jsxs('div', { className: 'rd rd-finding', children: [
    jsx(FindShow, { player, owner, rows, onPlay: row => void play(row), labelOf: row => primaryLabel(row, { active, status, pending }), onNews, onOpen: stopFinding, onClose: shows.length ? stopFinding : null,
      onUse: () => setPanel('add'), onAdded: record => { lastAdded.current = record.id }, onBrought: line => { lastAdded.current = null; setPanel(null); setSelectedFeed(null); setNotice(line) } }),
    error && jsx('p', { className: 'hel-error', role: 'alert', children: error })
  ] })
  const refreshAction = jsx(IconAction, { icon: 'refresh', className: list.isFetching || feed && player.feeds.isRefreshing(feed.id) ? 'hel-spin' : '', onClick: refresh, disabled: list.isFetching || !!(feed && player.feeds.isRefreshing(feed.id)), label: list.isFetching || feed && player.feeds.isRefreshing(feed.id) ? 'Refreshing' : 'Refresh' })
  const binAction = jsx(IconAction, { icon: 'bin', label: 'Remove show', 'aria-expanded': panel === 'remove', onClick: () => setPanel(panel === 'remove' ? null : 'remove') })
  const removePanel = panel === 'remove' && show && jsx('div', { className: 'hel-addfeed', role: 'group', 'aria-label': `Remove ${show.title}`, children: feed ? jsxs('p', { className: 'hel-addline', children: [
    `Remove ${show.title} and its ${plural(show.count, 'episode')} from Hermes? `,
    jsx(TextAction, { onClick: async () => { try { await player.feeds.remove(owner, feed.id); setPanel(null); setSelectedFeed(null); setNotice(`Removed ${show.title}.`) } catch (e) { setError(feedMessage(e)) } }, children: 'Remove' }), ' ',
    jsx(TextAction, { onClick: () => setPanel(null), children: 'Keep' })
  ] }) : jsxs('p', { className: 'hel-addline', children: [
    `${show.title} is kept by Articles. Unsubscribe from it there, in Articles, under Edit. `,
    jsx(TextAction, { onClick: () => { setPanel(null); host.navigate('/media?tab=articles') }, children: 'Open Articles' }), ' ',
    jsx(TextAction, { onClick: () => setPanel(null), children: 'Close' })
  ] }) })
  const picks = [
    shows.length > 1 && !selectedFeed && jsx(Pick, { label: 'Show', value: selectedFeed || '', onChange: value => { setSelectedFeed(value || null); setSeason('') }, options: [['', 'All shows'], ...shows.map(value => [value.id, value.title])] }),
    seasons.length > 0 && jsx(Pick, { label: 'Season', value: season, onChange: setSeason, options: [['', 'All seasons'], ...seasons.map(value => [value, `Season ${value} (${scoped.filter(row => row.season === value).length})`])] }),
    jsx(Pick, { label: 'Listening', value: listen, onChange: setListen, options: LISTEN_STATES }),
    jsx(Pick, { label: 'Order', value: order, onChange: value => setOrders(old => ({ ...old, [sortKey]: value })), options: [['newest', 'Newest first'], ['oldest', 'Oldest first']] }),
    jsx(IconAction, { icon: 'calendar', className: from || to ? 'hel-on' : '', label: from || to ? 'Dates (set)' : 'Dates', 'aria-expanded': datesOpen, onClick: () => setDatesOpen(!datesOpen) }),
    filtered && jsx(TextAction, { onClick: clearFilters, children: 'Clear filters' })
  ]
  const jumpAction = canJump && jsx(IconAction, { icon: 'latestDown', label: 'Jump to latest', onClick: jump })
  const datesPanel = datesOpen && jsxs('div', { className: 'hel-dates', children: [
    jsxs('label', { className: 'hel-pick hel-date', children: [jsx('span', { className: 'hel-date-label', children: 'From' }), jsx('input', { type: 'date', 'aria-label': 'From date', value: from, onChange: event => setFrom(event.target.value) })] }),
    jsxs('label', { className: 'hel-pick hel-date', children: [jsx('span', { className: 'hel-date-label', children: 'To' }), jsx('input', { type: 'date', 'aria-label': 'To date', value: to, min: from || undefined, onChange: event => setTo(event.target.value) })] })
  ] })
  const earlierLine = range.start > 0 && jsx('p', { className: 'hel-window', children: jsx(TextAction, { onClick: () => setRange(value => ({ ...value, start: Math.max(0, value.start - EPISODE_WINDOW) })), children: `Show ${plural(Math.min(EPISODE_WINDOW, range.start), 'earlier episode')}` }) })
  const moreLine = end < visible.length && jsx('p', { ref: moreRef, className: 'hel-window', children: jsx(TextAction, { onClick: () => setRange(value => ({ ...value, end: value.end + EPISODE_WINDOW })), children: `Show ${plural(Math.min(EPISODE_WINDOW, visible.length - end), 'more episode')}` }) })
  const lines = []
  for (let index = range.start; index < end; index++) { const row = visible[index]; lines.push(jsx(EpisodeLine, { ...rowProps(row, index) }, row.id)) }
  const top = active ? rows.find(row => row.id === active.id) : latestBegun(rows) || selectEpisodes(rows, { state: 'unplayed' }).find(canPlay)
  const on = alone && active && scoped.some(row => row.id === active.id) ? active : null
  const next = alone && (on ? scoped.find(row => row.id === on.id) : latestBegun(scoped) || selectEpisodes(scoped, { state: 'unplayed', order }).find(canPlay) || selectEpisodes(scoped, { order }).find(canPlay))
  const goBack = () => { setSelectedFeed(null); setSeason(''); setQuery('') }
  return jsxs('div', { ref: root, className: 'rd', 'aria-label': alone ? alone.title : undefined, onKeyDown: event => { if (event.key === 'Escape' && alone && !event.defaultPrevented) { event.stopPropagation(); goBack() } }, children: [
    jsxs('div', { className: 'rd-tools', children: [
      rows.length > 0 && jsx(PageSearch, { label: searchLabel, placeholder: 'Find an episode', value: query, onChange: setQuery }),
      !alone && jsx(IconAction, { icon: 'plus', label: 'Find a show', onClick: () => setPanel('add') }), refreshAction,
      alone && jsxs('button', { type: 'button', className: 'pl-back', onClick: goBack, children: [jsx(Icon, { name: 'back', size: 16 }), 'All podcasts'] })
    ].filter(Boolean).map((node, at) => jsx(Fragment, { children: node }, at)) }),
    alone && jsx(ShowTop, { player, small: !embedded, show: alone, art: kept.art[alone.id], on, next, label: next ? primaryLabel(next, { active, status, pending }) : '', busy: !!pending, onPlay: () => play(next) }),
    !alone && (active || top) && jsx(PodcastAir, { player, ctx, small: !embedded, episode: active, row: top, label: top ? primaryLabel(top, { active, status, pending }) : 'Play', busy: !!pending, onPlay: () => play(top) }),
    !alone && shows.length > 0 && jsx(PagePart, { name: 'Shows', count: shows.length, children: jsx('ul', { className: 'rd-shelf', children: shows.map(value => jsx('li', { children:
      jsxs('button', { type: 'button', className: 'rd-cover', 'data-show': value.id, title: value.title, onClick: () => { setSelectedFeed(value.id); setSeason(''); setQuery('') }, children: [
        jsx(Cover, { art: kept.art[value.id], title: value.title, size: 124 }), jsx('b', { children: value.title }), jsx('small', { children: plural(value.count, 'episode') })] }) }, value.id)) }) }),
    notice && jsx('p', { className: 'rd-note', role: 'status', children: notice }),
    error && jsx('p', { className: 'hel-error', role: 'alert', children: error }),
    jsxs(PagePart, { name: 'Episodes', count: filtered ? `${visible.length} of ${scoped.length}` : feed?.partial ? `${feed.partial === 'oldest' ? 'oldest' : 'newest'} ${scoped.length}` : scoped.length, picks: rows.length > 0 && [...picks, jumpAction, show && !show.id.startsWith('site:') && binAction].filter(Boolean).map((node, at) => jsx(Fragment, { children: node }, at)), children: [
      removePanel, datesPanel, feed?.error && scoped.length > 0 && jsx('p', { className: 'rd-note', role: 'status', children: `Last refresh failed. ${feed.error}` }), earlierLine, emptyLine,
      jsx('ul', { ref: listRef, 'aria-label': 'Episodes', onKeyDown, children: lines }), moreLine
    ] })
  ] })
}
function EpisodeLibrary({ player, ctx, initialTab = 'stations', hideMusic = false, embedded = false, view, onView }) {
  const profile = useValue(host.state.profile), connection = useValue(host.state.connectionId), owner = JSON.stringify([connection || 'local', profile])
  return jsx(EpisodeLibraryOwner, { player, ctx, owner, initialTab, hideMusic, embedded, view, onView }, `${owner}:${initialTab}:${hideMusic}:${embedded}`)
}
function EpisodeLibraryOwner({ player, ctx, owner, initialTab = 'stations', hideMusic = false, embedded = false, view, onView }) {
  const [query, setQuery] = useState(''), [season, setSeason] = useState(''), [ownTab, setOwnTab] = useState(hideMusic && initialTab === 'music' || !embedded && initialTab === 'news' ? 'stations' : initialTab), tab = view || ownTab, setTab = view ? onView : setOwnTab, [selectedFeed, setSelectedFeed] = useState(() => !embedded && player.sideList.get()?.tab === 'episodes' ? player.sideList.get().id : null)
  const [newsFeed, setNewsFeed] = useState(null)
  const active = useValue(player.episode), position = useValue(player.position), status = useValue(player.status)
  useValue(player.feeds.state)
  useEffect(() => { void player.feeds.load() }, [player])
  // A playlist or a show asked for while the side view stands open on something else.
  const asked = useValue(player.sideList)
  useEffect(() => { if (!asked || embedded) return; setOwnTab(asked.tab); setSelectedFeed(asked.tab === 'episodes' ? asked.id : null); setQuery(''); setSeason('') }, [asked, embedded])
  const list = useQuery({ queryKey: ['pm-radio-podcasts', 'library', owner], queryFn: () => libraryRequest('list', owner), staleTime: 0, retry: false, refetchOnWindowFocus: false })
  useEffect(() => { const refresh = event => { if (event.detail?.owner === owner) void list.refetch?.() }; window.addEventListener('hermes-rss-library-changed', refresh); return () => window.removeEventListener('hermes-rss-library-changed', refresh) }, [owner, list.refetch])
  useEffect(() => { if (tab === 'episodes') void player.feeds.refreshStale(owner) }, [tab, owner, player])
  const rows = [...(list.data?.episodes || []), ...player.feeds.rows(owner)].map(row => active?.id === row.id ? { ...row, progress: { ...row.progress, time: position.time, duration: position.duration, completed: status === 'ended' } } : row)
  const shows = showsOf(rows, player.feeds.feedsFor(owner))
  // News is a third tab on the Media page only: the Media shell (hermes-rss) has a
  // fixed Articles | Podcasts | Music switch and no way for another plugin to add one.
  const tabs = [...(hideMusic ? ['stations', 'episodes'] : ['stations', 'episodes', 'music']), ...(embedded ? ['news'] : [])]
  const name = value => value === 'episodes' ? 'Podcasts' : value === 'music' ? 'Music' : value === 'news' ? 'News' : 'Radio'
  const openShow = feed => { setSelectedFeed(feed.id); setTab('episodes'); setQuery(''); setSeason('') }
  const pick = value => { if (value !== tab) { setSelectedFeed(null); setSeason('') } setTab(value) }
  return jsxs('section', { className: 'hermes-episode-library hel-root', 'data-embedded': embedded ? 'true' : undefined, 'aria-label': 'Audio library', children: [
    !view && jsx('div', { className: 'hel-tabs', role: 'tablist', 'aria-label': 'Library source', onKeyDown: event => {
      const at = tabs.indexOf(tab), next = event.key === 'ArrowRight' ? (at + 1) % tabs.length : event.key === 'ArrowLeft' ? (at + tabs.length - 1) % tabs.length : event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : -1
      if (next < 0) return
      event.preventDefault(); pick(tabs[next]); event.currentTarget.querySelectorAll('[role=tab]')[next]?.focus()
    }, children: tabs.map(value => jsx('button', { type: 'button', role: 'tab', 'aria-selected': tab === value, tabIndex: tab === value ? 0 : -1, onClick: () => pick(value), children: name(value) }, value)) }),
    tab === 'music' ? jsx(PlaylistsPage, { player, side: !embedded })
      : tab === 'stations' ? jsx(RadioPage, { player, ctx, small: !embedded, podcasts: shows, onPodcast: openShow })
      : tab === 'news' ? jsx(NewsView, { player, owner, ctx, initialFeed: newsFeed, onPodcastAdded: record => { setSelectedFeed(record.id); setSeason(''); setQuery(''); setTab('episodes') } })
      : jsx(EpisodesView, { player, ctx, owner, embedded, rows, shows, list, selectedFeed, setSelectedFeed, query, setQuery, season, setSeason, onNews: embedded ? record => { setNewsFeed(record.id); setTab('news') } : null }),
    // While an episode is on it stays at the foot of the other tabs, and of the page of another show; the small window has the player beside it.
    active && embedded && (tab !== 'episodes' || selectedFeed && shows.some(show => show.id === selectedFeed) && rows.find(row => row.id === active.id)?.feedId !== selectedFeed) && jsx('div', { className: 'rd rd-foot', children: jsx(PodcastAir, { player, ctx, episode: active, row: rows.find(row => row.id === active.id), label: 'Play', busy: false }) }),
    tab !== 'music' && player.music.state.get().error && jsx('p', { className: 'hel-error', role: 'alert', children: player.music.state.get().error })
  ] })
}
// END EPISODE LIST

// BEGIN NEWS READER
// News: an article reader of this plugin's own, a third tab beside Radio and Podcast
// episodes on the Media page. The Media shell (hermes-rss, a community plugin whose
// file is not edited) draws a fixed Articles | Podcasts | Music switch and offers no
// way for another plugin to add a top tab, so News sits inside Podcasts. Articles
// (hermes-rss) is untouched and keeps its own subscriptions.
//
// Network: the same road as Add feed for podcasts (feedShell, fetchFeedBytes):
// curl run by the profile's gateway, pinned to a public IPv4 address resolved first,
// http and https only, standard ports, no credentials, 2 MB, 20 seconds, redirects
// followed one at a time and each checked again. News adds only conditional
// requests (If-None-Match / If-Modified-Since) and reads back ETag / Last-Modified.
//
// Nothing runs on a timer: feeds are refreshed when the News tab opens (those not
// fetched for 30 minutes) and when Refresh is pressed, three at a time; when the tab
// closes no further feed is started. Full articles are fetched only when asked for,
// one article at a time.
//
// Feed HTML is untrusted. It is parsed in an inert document (DOMParser runs no script
// and loads nothing) and the article is rebuilt with createElement from an allowlist;
// no feed markup is ever assigned as HTML to the page.
//
// Storage, in this plugin's data folder (ctx.files 'data'):
//   news-feeds.json            the feed list, in the user's order (and .previous.json,
//                              the copy before the last change)
//   news-feed-<id>.json        one feed's cached articles
//   news-state.json            read and starred article ids (and .previous.json)
const NEWS_LIMITS = { feeds: 200, perFeed: 600, items: 3000, bytes: 12000000, content: 150000, summary: 400, stale: 30 * 60000, concurrency: 3,
  opmlBytes: 1000000, outlines: 500, nodes: 6000, depth: 40, images: 60, full: 300000 }
const NEWS_ACCEPT = 'Accept: application/rss+xml, application/atom+xml, application/feed+json, application/xml, text/xml, text/html;q=0.8, */*;q=0.5'
const PAGE_ACCEPT = 'Accept: text/html, application/xhtml+xml;q=0.9, */*;q=0.5'
const CONTENT_NS = 'http://purl.org/rss/1.0/modules/content/'
const HTML_NS = 'http://www.w3.org/1999/xhtml'

// Plain text of untrusted HTML, read in an inert document.
function htmlText(html) {
  if (!html) return ''
  const doc = new DOMParser().parseFromString(`<!doctype html><body>${String(html).slice(0, NEWS_LIMITS.content)}`, 'text/html')
  for (const node of doc.body.querySelectorAll('script,style,noscript,template,iframe,object,svg,math')) node.remove()
  // Blocks end with a space, so paragraphs do not run together.
  for (const node of doc.body.querySelectorAll('p,div,br,li,dt,dd,h1,h2,h3,h4,h5,h6,blockquote,pre,tr,td,th,figcaption,section,article')) node.after(' ')
  return (doc.body.textContent || '').replace(/\s+/g, ' ').trim()
}
const wordCount = text => text ? text.split(/\s+/).filter(Boolean).length : 0
const escapeHtml = text => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const textAsHtml = text => String(text || '').split(/\n\s*\n/).map(part => part.trim()).filter(Boolean).map(part => `<p>${escapeHtml(part).replace(/\n/g, '<br>')}</p>`).join('')
// An address from a feed or page; an empty one is no address (not the page's own).
const newsAddress = (raw, base) => typeof raw === 'string' && raw.trim() ? webAddress(raw, base) : ''
const clip = (text, size) => text.length > size ? `${text.slice(0, size - 1).replace(/\s+\S*$/, '')}…` : text

// One article as News keeps it. A feed "carries full text" for an item when its
// content (content:encoded, Atom content, content_html) runs to 120 words, or its
// description to 200; otherwise the item is summary-only.
function newsItem({ key, title, link, published, author, summaryHtml, contentHtml, media }) {
  const content = String(contentHtml || '').slice(0, NEWS_LIMITS.content), summary = String(summaryHtml || '')
  let full = wordCount(htmlText(content)) >= 120 ? content : ''
  if (!full && summary && wordCount(htmlText(summary)) >= 200) full = summary.slice(0, NEWS_LIMITS.content)
  const text = htmlText(summary) || htmlText(content)
  return { key, title, link, published, author, summary: clip(text, NEWS_LIMITS.summary), summaryHtml: full ? '' : (summary || content).slice(0, 20000), content: full, media: media || null }
}

// RSS 2.0, RSS 1.0, Atom and JSON Feed. A page that is HTML comes back as
// { site: true } so the feeds it links to can be offered. A document type
// declaration is refused before parsing, so no entity can be declared or expanded.
function parseNewsText(text, base, type = '') {
  const start = feedStart(text)
  if (/^[[{]/.test(start)) return parseJsonFeed(text, base)
  if (/^<!doctype\s+html|^<html[\s>]/i.test(start)) return { site: true }
  if (/^<!(doctype|entity)/i.test(start)) feedFail(FEED_TEXT.unreadable)
  const rootName = /^<(?:[A-Za-z_][\w.-]*:)?(rss|feed|RDF)[\s>/]/.exec(start)?.[1]
  if (!rootName) {
    if (/html/i.test(type) || /<(html|head|body|meta|link)[\s>]/i.test(text.slice(0, 4000))) return { site: true }
    feedFail(FEED_TEXT.notFeed)
  }
  const doc = new DOMParser().parseFromString(text, 'application/xml')
  if (doc.getElementsByTagName('parsererror').length) feedFail(FEED_TEXT.unreadable)
  if (doc.getElementsByTagName('*').length > FEED_LIMITS.elements) feedFail('That feed has too much in it to read.')
  const root = doc.documentElement, atom = root.localName === 'feed', rdf = root.localName === 'RDF'
  const kids = node => [...node.children]
  const plain = (node, ...names) => kids(node).find(child => names.includes(child.localName) && !child.prefix)
  const tune = (node, name) => kids(node).find(child => child.localName === name && (child.namespaceURI === ITUNES_NS || /^itunes:/i.test(child.nodeName)))
  const channel = atom ? root : plain(root, 'channel') || kids(root).find(child => child.localName === 'channel')
  if (!channel) feedFail(FEED_TEXT.notFeed)
  const holder = rdf ? root : channel
  const entries = kids(holder).filter(child => child.localName === (atom ? 'entry' : 'item'))
  const alternate = node => kids(node).find(child => child.localName === 'link' && ['', 'alternate'].includes(child.getAttribute('rel') || ''))
  const atomHtml = node => {
    if (!node || node.getAttribute('src')) return ''
    const kind = (node.getAttribute('type') || 'text').toLowerCase()
    if (kind === 'xhtml') { const div = kids(node).find(child => child.localName === 'div'); return div ? [...div.childNodes].map(child => new XMLSerializer().serializeToString(child)).join('') : '' }
    return /html/.test(kind) ? node.textContent || '' : textAsHtml(node.textContent)
  }
  const items = []
  for (const entry of entries.slice(0, FEED_LIMITS.items)) {
    const title = plainText(plain(entry, 'title')).slice(0, 500) || 'Untitled'
    let link = atom ? newsAddress(alternate(entry)?.getAttribute('href'), base) : newsAddress(plain(entry, 'link')?.textContent, base)
    const guid = plain(entry, 'guid')
    if (!link && guid && guid.getAttribute('isPermaLink') !== 'false') link = newsAddress(guid.textContent, base)
    if (!link && rdf) link = newsAddress(entry.getAttributeNS('http://www.w3.org/1999/02/22-rdf-syntax-ns#', 'about'), base)
    const dateNode = plain(entry, 'pubDate', 'published', 'updated', 'issued') || kids(entry).find(child => child.localName === 'date')
    const when = Date.parse(dateNode?.textContent?.trim() || '')
    const authorNode = atom ? plain(entry, 'author') : kids(entry).find(child => child.localName === 'creator') || plain(entry, 'author')
    const author = plainText(atom && authorNode ? plain(authorNode, 'name') || authorNode : authorNode).slice(0, 120)
    const encoded = kids(entry).find(child => child.localName === 'encoded' && (child.namespaceURI === CONTENT_NS || /^content:/i.test(child.nodeName)))
    const contentHtml = atom ? atomHtml(plain(entry, 'content')) : encoded?.textContent || ''
    const summaryHtml = atom ? atomHtml(plain(entry, 'summary')) : plain(entry, 'description')?.textContent || ''
    const key = (plain(entry, 'guid', 'id')?.textContent || '').trim().slice(0, 2048) || link || `${title}\n${Number.isFinite(when) ? when : ''}`
    items.push(newsItem({ key, title, link, published: Number.isFinite(when) ? new Date(when).toISOString() : null, author, summaryHtml, contentHtml, media: enclosureOf(entry, base) }))
  }
  const site = atom ? newsAddress(alternate(channel)?.getAttribute('href'), base) : newsAddress(plain(channel, 'link')?.textContent, base)
  const itunes = !!(tune(channel, 'author') || tune(channel, 'category') || tune(channel, 'image') || tune(channel, 'explicit'))
  return { title: plainText(plain(channel, 'title')).slice(0, 300) || new URL(base).hostname, home: site,
    format: atom ? 'Atom' : rdf ? 'RSS 1.0' : `RSS ${/^\d(\.\d+)?$/.test(root.getAttribute('version') || '') ? root.getAttribute('version') : '2.0'}`,
    kind: items.some(item => item.media) || !items.length && itunes ? 'podcast' : 'news', total: entries.length, items }
}
function parseJsonFeed(text, base) {
  let data
  try { data = JSON.parse(text) } catch { feedFail(FEED_TEXT.unreadable) }
  if (!data || typeof data !== 'object' || Array.isArray(data) || !/^https?:\/\/jsonfeed\.org\/version\/1(\.\d+)?$/.test(String(data.version || '')) || !Array.isArray(data.items)) feedFail(FEED_TEXT.notFeed)
  const str = (value, size) => typeof value === 'string' ? value.slice(0, size) : typeof value === 'number' ? String(value) : ''
  const items = []
  for (const entry of data.items.slice(0, FEED_LIMITS.items)) {
    if (!entry || typeof entry !== 'object') continue
    const link = newsAddress(str(entry.url, 2048), base) || newsAddress(str(entry.external_url, 2048), base)
    const when = Date.parse(str(entry.date_published, 64) || str(entry.date_modified, 64))
    const contentHtml = str(entry.content_html, NEWS_LIMITS.content) || textAsHtml(str(entry.content_text, NEWS_LIMITS.content))
    const title = str(entry.title, 2000).replace(/\s+/g, ' ').trim().slice(0, 500) || clip(htmlText(contentHtml), 120) || 'Untitled'
    const authors = Array.isArray(entry.authors) ? entry.authors : entry.author ? [entry.author] : []
    const author = authors.slice(0, 8).map(value => str(value?.name, 120).replace(/\s+/g, ' ').trim()).filter(Boolean).join(', ').slice(0, 120)
    const attachment = Array.isArray(entry.attachments) ? entry.attachments.find(value => /^(audio|video)\//.test(str(value?.mime_type, 100))) : null
    const mediaUrl = attachment ? newsAddress(str(attachment.url, 2048), base) : ''
    const media = mediaUrl ? { url: mediaUrl, type: str(attachment.mime_type, 100).toLowerCase(), length: Number.isSafeInteger(attachment.size_in_bytes) ? attachment.size_in_bytes : null } : null
    const key = str(entry.id, 2048).trim() || link || `${title}\n${Number.isFinite(when) ? when : ''}`
    items.push(newsItem({ key, title, link, published: Number.isFinite(when) ? new Date(when).toISOString() : null, author, summaryHtml: entry.summary ? textAsHtml(str(entry.summary, 20000)) : '', contentHtml, media }))
  }
  return { title: str(data.title, 300).replace(/\s+/g, ' ').trim() || new URL(base).hostname, home: newsAddress(str(data.home_page_url, 2048), base), format: 'JSON Feed',
    kind: items.some(item => item.media) ? 'podcast' : 'news', total: data.items.length, items }
}
// A JSON Feed podcast in the shape the podcast list keeps.
const jsonPodcast = feed => ({ title: feed.title, format: feed.format, kind: 'podcast', itunes: false, total: feed.total,
  items: feed.items.map(item => ({ key: item.key, title: item.title, link: item.link, published: item.published, duration: 0, season: '', episode: '', media: item.media })) })
// A site's own pointers to its feeds, RSS, Atom and JSON Feed, read from an inert document.
function discoverNewsFeeds(text, base) {
  const doc = new DOMParser().parseFromString(text.slice(0, FEED_LIMITS.bytes), 'text/html')
  const found = []
  for (const link of doc.querySelectorAll('link[rel][href]')) {
    if (!link.getAttribute('rel').toLowerCase().split(/\s+/).includes('alternate')) continue
    const type = (link.getAttribute('type') || '').toLowerCase().split(';')[0].trim(), title = (link.getAttribute('title') || '').replace(/\s+/g, ' ').trim().slice(0, 200)
    // application/json alternates are usually a CMS's API, not a feed: only one that says it is a JSON Feed.
    const kind = /^application\/(rss|rdf)\+xml$/.test(type) ? 'RSS' : type === 'application/atom+xml' ? 'Atom'
      : type === 'application/feed+json' || type === 'application/json' && (/json ?feed/i.test(title) || /feed\.json$/i.test(link.getAttribute('href'))) ? 'JSON Feed' : ''
    if (!kind) continue
    let url
    try { url = feedAddress(new URL(link.getAttribute('href'), base).href) } catch { continue }
    if (found.some(option => sameAddress(option.url, url.href))) continue
    found.push({ url: url.href, title, type: kind })
    if (found.length >= 8) break
  }
  return found
}
// Fetch an address for News and say what it is: a feed, nothing new (304), or a page
// with the feeds it lists. A podcast is also read the way the podcast list reads it,
// so it can be handed over.
// One download file per fetch under way (at most NEWS_LIMITS.concurrency plus one article).
const newsSlots = new Set()
async function withNewsSlot(work) {
  let slot = 0
  while (newsSlots.has(slot)) slot++
  newsSlots.add(slot)
  try { return await work(`news-${slot}`) } finally { newsSlots.delete(slot) }
}
async function fetchNewsAddress(url, { conditional = null } = {}) {
  const got = await download(url, { as: 'news', conditional, validators: true, accept: NEWS_ACCEPT })
  if (got.notModified) return { notModified: true, url: got.url.href }
  const text = decodeFeedText(got.bytes, got.type)
  const parsed = parseNewsText(text, got.url.href, got.type)
  if (parsed.site) return { site: true, url: got.url.href, options: discoverNewsFeeds(text, got.url.href) }
  let podcast = null
  if (parsed.kind === 'podcast') try { podcast = parsed.format === 'JSON Feed' ? jsonPodcast(parsed) : parseFeedText(text, got.url.href, got.type) } catch {}
  return { feed: parsed, podcast, url: got.url.href, etag: got.etag || '', lastModified: got.lastModified || '' }
}

// ── The article builder (untrusted HTML → DOM built with createElement).
// Kept: headings, paragraphs, line breaks, rules, lists, block quotes, links,
// images, figures and captions, code and preformatted text, simple tables, strong,
// small, sub/sup, del, definition lists. Emphasis (em, i, cite, var, dfn) is set
// upright and plain: the theme has no italic, and bold everywhere would shout.
// Dropped with their contents: scripts, styles, frames, objects, forms and their
// controls, SVG/MathML, media players, templates, head matter. Everything else
// is unwrapped to its text. No attribute is copied: links get only an http(s)
// href; images only an https src (lazy, no referrer) and an alt; table cells a
// numeric colspan/rowspan; ordered lists a numeric start.
const ARTICLE_KEEP = { P: 'p', BR: 'br', HR: 'hr', H1: 'h2', H2: 'h2', H3: 'h3', H4: 'h4', H5: 'h4', H6: 'h4', UL: 'ul', OL: 'ol', LI: 'li', BLOCKQUOTE: 'blockquote',
  A: 'a', IMG: 'img', FIGURE: 'figure', FIGCAPTION: 'figcaption', PRE: 'pre', CODE: 'code', KBD: 'code', SAMP: 'code', TT: 'code', STRONG: 'strong', B: 'strong',
  EM: 'span', I: 'span', CITE: 'span', VAR: 'span', DFN: 'span', U: 'span', MARK: 'span', INS: 'span', ABBR: 'span', Q: 'q', SMALL: 'small', SUB: 'sub', SUP: 'sup', DEL: 'del', S: 'del', STRIKE: 'del',
  TABLE: 'table', CAPTION: 'caption', THEAD: 'thead', TBODY: 'tbody', TFOOT: 'tfoot', TR: 'tr', TH: 'th', TD: 'td', DL: 'dl', DT: 'dt', DD: 'dd' }
const ARTICLE_DROP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'IFRAME', 'FRAME', 'FRAMESET', 'OBJECT', 'EMBED', 'APPLET', 'PARAM', 'FORM', 'INPUT', 'BUTTON', 'SELECT', 'OPTION', 'OPTGROUP',
  'TEXTAREA', 'DATALIST', 'OUTPUT', 'METER', 'PROGRESS', 'CANVAS', 'VIDEO', 'AUDIO', 'SOURCE', 'TRACK', 'MAP', 'AREA', 'LINK', 'META', 'BASE', 'HEAD', 'TITLE', 'DIALOG', 'PORTAL', 'SLOT', 'NAV'])
// Tracking pixels: a declared size of 2 px or less, or a known counter address.
const BEACON_HOSTS = ['feedburner.com', 'feedproxy.google.com', 'feedsportal.com', 'pixel.wp.com', 'stats.wordpress.com', 'scorecardresearch.com', 'google-analytics.com', 'googletagmanager.com',
  'doubleclick.net', 'quantserve.com', 'chartbeat.net', 'parsely.com', 'list-manage.com', 'mailchimp.com', 'substackcdn.com/open', 'analytics.twitter.com', 'facebook.com', 'bat.bing.com']
const BEACON_LABEL = /^(pixel|pixels|beacon|track|tracking|tracker|stats|analytics|counter|metrics|open|imp)\./
const BEACON_PATH = /(^|[/_.-])(pixel|beacon|tracking|tracker|track|open|impression|imp|1x1|spacer|blank|transparent)(\.(gif|png|jpe?g|webp)|\/|$)|\/~r\/|\/~ff\/|\/~f\/|\/wf\/open|\/e\/o\/|[?&](uid|subscriber|email|recipient)=/i
function isBeacon(src, width, height) {
  if (width !== null && width <= 2 || height !== null && height <= 2) return true
  try {
    const url = new URL(src), name = url.hostname.toLowerCase()
    if (BEACON_HOSTS.some(entry => { const [hostPart, pathPart] = entry.split(/(?=\/)/); return (name === hostPart || name.endsWith(`.${hostPart}`)) && (!pathPart || url.pathname.startsWith(pathPart)) })) return true
    return BEACON_LABEL.test(name) || BEACON_PATH.test(url.pathname + url.search)
  } catch { return true }
}
const pixelSize = (node, name) => { const raw = (node.getAttribute(name) || '').trim(); const style = new RegExp(`(?:^|;)\\s*${name}\\s*:\\s*(\\d+(?:\\.\\d+)?)px`, 'i').exec(node.getAttribute('style') || ''); const value = /^\d+(\.\d+)?(px)?$/.test(raw) ? parseFloat(raw) : style ? parseFloat(style[1]) : null; return Number.isFinite(value) ? value : null }
function imageSource(node, base) {
  const raw = node.getAttribute('src') || node.getAttribute('data-src') || ''
  if (/^\s*data:/i.test(raw)) return ''
  const src = newsAddress(raw, base)
  if (!src || !/^https:/i.test(src)) return ''
  if (/display\s*:\s*none|visibility\s*:\s*hidden/i.test(node.getAttribute('style') || '')) return ''
  return isBeacon(src, pixelSize(node, 'width'), pixelSize(node, 'height')) ? '' : src
}
function buildArticle(html, base, doc = document) {
  const source = new DOMParser().parseFromString(`<!doctype html><body>${String(html || '').slice(0, NEWS_LIMITS.full)}`, 'text/html')
  const out = doc.createDocumentFragment()
  let nodes = 0, images = 0
  const count = name => { const value = Number(name); return Number.isInteger(value) && value > 1 && value <= 20 ? value : 0 }
  const walk = (from, to, depth) => {
    for (const node of [...from.childNodes]) {
      if (++nodes > NEWS_LIMITS.nodes) return
      if (node.nodeType === 3) { to.append(doc.createTextNode(node.data)); continue }
      if (node.nodeType !== 1 || node.namespaceURI !== HTML_NS) continue
      const tag = node.localName.toUpperCase()
      if (ARTICLE_DROP.has(tag)) continue
      if (depth >= NEWS_LIMITS.depth) { to.append(doc.createTextNode(node.textContent || '')); continue }
      const as = ARTICLE_KEEP[tag]
      if (!as) { walk(node, to, depth + 1); continue }
      if (tag === 'IMG') {
        const src = imageSource(node, base)
        if (!src || ++images > NEWS_LIMITS.images) continue
        const img = doc.createElement('img')
        // Lazy before the address: a lazy image outside the page never loads.
        img.loading = 'lazy'; img.decoding = 'async'; img.referrerPolicy = 'no-referrer'
        img.alt = (node.getAttribute('alt') || '').replace(/\s+/g, ' ').trim().slice(0, 300)
        const width = pixelSize(node, 'width'), height = pixelSize(node, 'height')
        if (width && height && width <= 4000 && height <= 4000) { img.width = Math.round(width); img.height = Math.round(height) }
        img.src = src
        to.append(img)
        continue
      }
      if (tag === 'A') {
        const href = newsAddress(node.getAttribute('href'), base)
        if (!href) { walk(node, to, depth + 1); continue }
        const a = doc.createElement('a')
        a.href = href; a.rel = 'noopener noreferrer'; a.target = '_blank'; a.title = href
        walk(node, a, depth + 1)
        to.append(a)
        continue
      }
      const element = doc.createElement(as)
      if (as === 'th' || as === 'td') { if (count(node.getAttribute('colspan'))) element.colSpan = count(node.getAttribute('colspan')); if (count(node.getAttribute('rowspan'))) element.rowSpan = count(node.getAttribute('rowspan')) }
      if (as === 'ol') { const start = Number(node.getAttribute('start')); if (Number.isInteger(start) && start >= 0 && start < 100000) element.start = start }
      if (as !== 'br' && as !== 'hr') walk(node, element, depth + 1)
      to.append(element)
    }
  }
  walk(source.body, out, 0)
  return out
}

// ── The full-article extractor ("Fetch full article"). A small readability-style
// pass over the publisher's page, read in an inert document: title, byline and date
// from their usual markup; scripts, styles, forms, nav, aside, footer, header and
// elements named like comments, sharing, promotions or navigation removed; then each
// paragraph-like block scores its parent (and half to the grandparent) by length and
// commas, scaled down by how much of the candidate is link text, with a bonus for
// <article>, <main> and articleBody. The best candidate is the article. Its words
// decide the honesty line: "good" at 250 words, or at 120 when it holds at least
// 60% of the page's paragraph text; "partial" at 60; less is "none".
const UNLIKELY_BLOCK = /comment|share|sharing|social|related|promo|newsletter|subscribe|signup|advert|sponsor|(^|[\s_-])ads?([\s_-]|$)|banner|sidebar|footer|masthead|breadcrumb|menu|(^|[\s_-])nav|cookie|consent|popup|modal|paywall|outbrain|taboola|recirc|more-stories|byline|toolbar/i
const LIKELY_BLOCK = /article|body|content|entry|main|post|story|text|prose/i
function extractArticle(html, base) {
  const doc = new DOMParser().parseFromString(String(html || '').slice(0, FEED_LIMITS.bytes), 'text/html')
  const first = (...selectors) => {
    for (const selector of selectors) {
      const node = doc.querySelector(selector), value = node?.getAttribute('content') || node?.getAttribute('datetime') || node?.textContent
      if (value && value.trim()) return value.replace(/\s+/g, ' ').trim()
    }
    return ''
  }
  const title = first('meta[property="og:title"]', 'meta[name="twitter:title"]', 'article h1', 'h1', 'title').slice(0, 300)
  const byline = first('meta[name="author"]', '[itemprop="author"] [itemprop="name"]', '[itemprop="author"]', '[rel="author"]', '.byline', '.author').replace(/^by\s+/i, '').slice(0, 160)
  const when = Date.parse(first('meta[property="article:published_time"]', 'meta[itemprop="datePublished"]', 'time[datetime]', '[itemprop="datePublished"]'))
  for (const node of doc.querySelectorAll('script,style,noscript,template,iframe,object,embed,form,button,input,select,textarea,svg,canvas,nav,aside,footer,header,[role=navigation],[role=complementary],[role=contentinfo],[role=banner],[hidden],[aria-hidden=true]')) node.remove()
  for (const node of [...doc.body.querySelectorAll('*')]) {
    if (!node.isConnected || /^(ARTICLE|MAIN|BODY)$/.test(node.tagName) || node.matches('[itemprop=articleBody]')) continue
    const names = `${typeof node.className === 'string' ? node.className : ''} ${node.id || ''}`
    if (names.trim() && UNLIKELY_BLOCK.test(names) && !LIKELY_BLOCK.test(names)) node.remove()
  }
  const scores = new Map()
  let pageWords = 0
  for (const block of doc.body.querySelectorAll('p, pre, blockquote, li, td')) {
    const text = block.textContent.replace(/\s+/g, ' ').trim()
    if (text.length < 25) continue
    if (!block.parentElement?.closest('p, pre, blockquote, li, td')) pageWords += wordCount(text)
    const score = 1 + (text.match(/[,，]/g) || []).length + Math.min(3, Math.floor(text.length / 100))
    const parent = block.parentElement, grand = parent?.parentElement
    if (parent) scores.set(parent, (scores.get(parent) || 0) + score)
    if (grand) scores.set(grand, (scores.get(grand) || 0) + score / 2)
  }
  let best = null, bestScore = 0
  for (const [node, raw] of scores) {
    const length = node.textContent.length || 1, links = [...node.querySelectorAll('a')].reduce((total, a) => total + a.textContent.length, 0)
    const bonus = /^(ARTICLE|MAIN)$/.test(node.tagName) || node.matches('[itemprop=articleBody]') ? 1.25 : LIKELY_BLOCK.test(`${typeof node.className === 'string' ? node.className : ''} ${node.id || ''}`) ? 1.1 : 1
    const score = raw * Math.max(0, 1 - links / length) * bonus
    if (score > bestScore) { best = node; bestScore = score }
  }
  if (best) for (const heading of best.querySelectorAll('h1')) if (heading.textContent.replace(/\s+/g, ' ').trim() === title) heading.remove()
  const words = best ? wordCount(best.textContent.replace(/\s+/g, ' ').trim()) : 0
  return { html: best && words ? best.innerHTML.slice(0, NEWS_LIMITS.full) : '', title, byline, date: Number.isFinite(when) ? new Date(when).toISOString() : '', words,
    quality: words >= 250 || words >= 120 && words >= pageWords * 0.6 ? 'good' : words >= 60 ? 'partial' : 'none' }
}
async function fetchArticlePage(link) {
  const url = feedAddress(link)
  let got
  try { got = await download(url, { as: 'page', accept: PAGE_ACCEPT }) }
  catch (error) { if (error instanceof FeedError && error.message === FEED_TEXT.big) feedFail('That page is larger than 2 MB, the most Hermes reads.'); throw error }
  const text = decodeFeedText(got.bytes, got.type), start = feedStart(text)
  if (!/html/i.test(got.type) && !/^<!doctype\s+html|^<html[\s>]/i.test(start) && !/<(html|body|article|p)[\s>]/i.test(text.slice(0, 20000))) feedFail('That address did not return a web page.')
  return { ...extractArticle(text, got.url.href), url: got.url.href }
}

// ── OPML. Read as XML with any document type refused (so no entity is declared or
// expanded), 1 MB at most, 500 feeds at most; every address passes the same check
// as a typed one. Written with the DOM, so titles and addresses are escaped.
function parseOpml(text) {
  const raw = String(text || '')
  if (raw.length > NEWS_LIMITS.opmlBytes) feedFail('That OPML file is larger than 1 MB, the most Hermes reads.')
  if (/<!DOCTYPE|<!ENTITY/i.test(raw)) feedFail('That OPML file declares a document type. Hermes does not read those.')
  const doc = new DOMParser().parseFromString(raw, 'application/xml')
  if (doc.getElementsByTagName('parsererror').length || doc.documentElement?.localName !== 'opml') feedFail('That is not an OPML file.')
  const outlines = doc.getElementsByTagName('outline')
  if (outlines.length > NEWS_LIMITS.outlines * 4) feedFail('That OPML file lists more than 500 feeds.')
  const feeds = [], refused = []
  for (const node of outlines) {
    const address = node.getAttribute('xmlUrl') || node.getAttribute('xmlurl')
    if (!address) continue
    let url
    try { url = feedAddress(address).href } catch (error) { refused.push({ address: address.slice(0, 200), reason: feedMessage(error) }); continue }
    if (feeds.some(feed => sameAddress(feed.url, url))) continue
    if (feeds.length >= NEWS_LIMITS.outlines) feedFail('That OPML file lists more than 500 feeds.')
    feeds.push({ url, title: (node.getAttribute('title') || node.getAttribute('text') || '').replace(/\s+/g, ' ').trim().slice(0, 300), site: newsAddress(node.getAttribute('htmlUrl'), url) })
  }
  return { feeds, refused }
}
function buildOpml(feeds) {
  const doc = document.implementation.createDocument('', 'opml', null)
  doc.documentElement.setAttribute('version', '2.0')
  const head = doc.createElement('head'), title = doc.createElement('title'), created = doc.createElement('dateCreated'), body = doc.createElement('body')
  title.textContent = 'Hermes News'; created.textContent = new Date().toUTCString()
  head.append(title, created)
  for (const feed of feeds) {
    const outline = doc.createElement('outline'), name = feed.name || feed.title || feed.url
    outline.setAttribute('type', 'rss'); outline.setAttribute('text', name); outline.setAttribute('title', name); outline.setAttribute('xmlUrl', feed.url)
    if (feed.site) outline.setAttribute('htmlUrl', feed.site)
    body.append(outline)
  }
  doc.documentElement.append(head, body)
  return `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(doc)}\n`
}

// ── The News store.
const NEWS_FILES = { feeds: 'news-feeds.json', feedsPrevious: 'news-feeds.previous.json', state: 'news-state.json', statePrevious: 'news-state.previous.json' }
const newsItemsFile = id => `news-feed-${id}.json`
const validNewsFeed = feed => feed && /^n[0-9a-f]{12}$/.test(feed.id) && typeof feed.owner === 'string' && typeof feed.title === 'string' && !!newsAddress(feed.url)
const validNewsItem = item => item && typeof item.id === 'string' && item.id.startsWith('pmn:') && typeof item.title === 'string'
const stampMap = value => value && typeof value === 'object' && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).filter(([key, at]) => key.startsWith('pmn:') && key.length <= 200 && Number.isFinite(at))) : {}
const itemTime = item => Date.parse(item.published || '') || Date.parse(item.seen || '') || 0
// Which cached articles go when News holds too many (count or bytes): never a
// starred one; read ones first, oldest first; then unread ones, oldest first.
function capNewsItems(items, read, starred) {
  const changed = new Set(), out = { ...items }
  const order = list => list.filter(entry => !starred[entry.item.id]).sort((a, b) => (read[b.item.id] ? 1 : 0) - (read[a.item.id] ? 1 : 0) || itemTime(a.item) - itemTime(b.item))
  const drop = new Set()
  for (const [id, list] of Object.entries(out)) {
    if (list.length <= NEWS_LIMITS.perFeed) continue
    let extra = list.length - NEWS_LIMITS.perFeed
    for (const entry of order(list.map(item => ({ item })))) { if (extra-- <= 0) break; drop.add(entry.item.id) }
    changed.add(id)
  }
  const all = Object.entries(out).flatMap(([feedId, list]) => list.filter(item => !drop.has(item.id)).map(item => ({ feedId, item, size: JSON.stringify(item).length })))
  let total = all.length, bytes = all.reduce((sum, entry) => sum + entry.size, 0)
  for (const entry of order(all)) {
    if (total <= NEWS_LIMITS.items && bytes <= NEWS_LIMITS.bytes) break
    drop.add(entry.item.id); total--; bytes -= entry.size; changed.add(entry.feedId)
  }
  for (const id of changed) out[id] = out[id].filter(item => !drop.has(item.id))
  return { items: out, changed, total, bytes }
}
function createNewsStore(ctx) {
  const files = ctx.files
  const state = atom({ loaded: false, feeds: [], items: {}, read: {}, starred: {}, refreshing: [], stamp: 0, problem: '' })
  const patch = values => state.set({ ...state.get(), ...values, stamp: state.get().stamp + 1 })
  const available = () => typeof files?.readText === 'function' && typeof files?.writeText === 'function'
  const refreshing = new Set()
  let loading = null, queue = Promise.resolve(), savedState = null
  const serial = work => { const next = queue.catch(() => {}).then(work); queue = next; return next }
  const readJson = async name => { const read = await files.readText('data', name); if (!read?.ok) return null; try { return JSON.parse(read.text) } catch { return undefined } }
  const writeJson = async (name, value) => { const wrote = await files.writeText('data', name, JSON.stringify(value)); if (!wrote?.ok) feedFail('Hermes could not save News. Check free disk space.') }
  function load() {
    if (loading) return loading
    loading = (async () => {
      if (!available()) { patch({ loaded: true, problem: 'This Hermes build cannot keep News feeds.' }); return }
      let data = await readJson(NEWS_FILES.feeds)
      if (data === undefined || data && !Array.isArray(data.feeds)) data = await readJson(NEWS_FILES.feedsPrevious)
      const feeds = Array.isArray(data?.feeds) ? data.feeds.filter(validNewsFeed).slice(0, NEWS_LIMITS.feeds) : []
      const items = {}
      for (const feed of feeds) { const saved = await readJson(newsItemsFile(feed.id)); items[feed.id] = Array.isArray(saved?.items) ? saved.items.filter(validNewsItem).slice(0, NEWS_LIMITS.perFeed) : [] }
      let marks = await readJson(NEWS_FILES.state)
      if (marks === undefined || marks && typeof marks.read !== 'object') marks = await readJson(NEWS_FILES.statePrevious)
      savedState = marks && typeof marks === 'object' ? { version: 1, read: stampMap(marks.read), starred: stampMap(marks.starred) } : null
      patch({ loaded: true, feeds, items, read: savedState?.read || {}, starred: savedState?.starred || {} })
    })().catch(() => patch({ loaded: true, problem: 'News could not be read from disk.' }))
    return loading
  }
  // The list and the read state are each written as the shows list is: the copy
  // before the change first (.previous.json), then the new one; a damaged file is
  // read from its previous copy.
  async function saveFeeds(feeds) {
    const before = state.get().feeds
    if (before.length) await writeJson(NEWS_FILES.feedsPrevious, { version: 1, feeds: before }).catch(() => {})
    await writeJson(NEWS_FILES.feeds, { version: 1, feeds })
  }
  // State writes coalesce without a timer: one in flight, the latest state after it.
  let stateWrite = null, stateAgain = false
  function saveState() {
    if (stateWrite) { stateAgain = true; return stateWrite }
    stateWrite = (async () => {
      do {
        stateAgain = false
        const s = state.get(), body = { version: 1, read: s.read, starred: s.starred }
        if (savedState) await writeJson(NEWS_FILES.statePrevious, savedState).catch(() => {})
        await writeJson(NEWS_FILES.state, body)
        savedState = body
      } while (stateAgain)
    })().catch(error => patch({ problem: feedMessage(error) })).finally(() => { stateWrite = null; if (stateAgain) void saveState() })
    return stateWrite
  }
  const writeItems = async (ids, items) => { for (const id of ids) if (items[id]) await writeJson(newsItemsFile(id), { version: 1, id, items: items[id] }) }
  const feedsFor = owner => state.get().feeds.filter(feed => feed.owner === owner)
  function merge(feedId, old, parsed) {
    const byId = new Map(old.map(item => [item.id, item])), seen = new Set(), now = new Date().toISOString(), out = []
    for (const item of parsed) {
      const id = `pmn:${feedId}:${feedHash(item.key)}`
      if (seen.has(id)) continue
      seen.add(id)
      const before = byId.get(id)
      out.push({ id, title: item.title, link: item.link, published: item.published, author: item.author || '', summary: item.summary || '', summaryHtml: item.summaryHtml || '', content: item.content || '',
        seen: before?.seen || now, ...(before?.full ? { full: before.full } : {}) })
    }
    // Articles the feed no longer lists stay cached until the cap lets them go.
    for (const item of old) if (!seen.has(item.id)) out.push(item)
    return out
  }
  // Read and starred marks for articles no longer cached are let go.
  const pruneMarks = items => { const ids = new Set(Object.values(items).flatMap(list => list.map(item => item.id))); const keep = map => Object.fromEntries(Object.entries(map).filter(([id]) => ids.has(id))); return { read: keep(state.get().read), starred: keep(state.get().starred) } }
  function add(owner, { url, parsed, etag = '', lastModified = '' }) {
    return serial(async () => {
      await load()
      if (!available()) feedFail('This Hermes build cannot keep News feeds.')
      if (feedsFor(owner).some(feed => sameAddress(feed.url, url))) feedFail('That feed is already in News.')
      if (state.get().feeds.length >= NEWS_LIMITS.feeds) feedFail(`News keeps at most ${NEWS_LIMITS.feeds} feeds.`)
      const id = `n${randomUuid().replaceAll('-', '').slice(0, 12)}`, now = new Date().toISOString()
      const capped = capNewsItems({ ...state.get().items, [id]: merge(id, [], parsed.items) }, state.get().read, state.get().starred)
      await writeItems(new Set([id, ...capped.changed]), capped.items)
      const feed = { id, owner, url: feedAddress(url).href, title: parsed.title, name: '', site: parsed.home || '', format: parsed.format, added: now, fetched: now, refreshed: now, error: '',
        etag: VALID_ETAG.test(etag) ? etag : '', lastModified: VALID_HTTP_DATE.test(lastModified) ? lastModified : '' }
      const feeds = [...state.get().feeds, feed]
      await saveFeeds(feeds)
      patch({ feeds, items: capped.items })
      return feed
    })
  }
  // OPML: feeds are listed at once and fetched afterwards.
  function addMany(owner, entries) {
    return serial(async () => {
      await load()
      if (!available()) feedFail('This Hermes build cannot keep News feeds.')
      const feeds = [...state.get().feeds], added = [], skipped = [], now = new Date().toISOString()
      for (const entry of entries) {
        if (feeds.some(feed => feed.owner === owner && sameAddress(feed.url, entry.url)) || feeds.length >= NEWS_LIMITS.feeds) { skipped.push(entry); continue }
        // The name the file gave it is kept as this feed's name if the feed calls itself something else.
        const feed = { id: `n${randomUuid().replaceAll('-', '').slice(0, 12)}`, owner, url: feedAddress(entry.url).href, title: entry.title || new URL(entry.url).hostname, name: '', imported: entry.title || '', site: entry.site || '', format: '',
          added: now, fetched: null, refreshed: null, error: '', etag: '', lastModified: '' }
        feeds.push(feed); added.push(feed)
      }
      if (added.length) { await saveFeeds(feeds); patch({ feeds, items: { ...state.get().items, ...Object.fromEntries(added.map(feed => [feed.id, []])) } }) }
      return { added, skipped }
    })
  }
  // Remove at once; the returned record is what Undo puts back.
  function remove(owner, id) {
    return serial(async () => {
      const all = state.get().feeds, index = all.findIndex(feed => feed.id === id && feed.owner === owner)
      if (index < 0) return null
      const feed = all[index], items = state.get().items[id] || []
      const feeds = all.filter((_, at) => at !== index)
      await saveFeeds(feeds)
      const trashed = await files.trash?.('data', newsItemsFile(id)).catch(() => null)
      if (!trashed?.ok) await files.writeText('data', newsItemsFile(id), JSON.stringify({ version: 1, id, items: [] })).catch(() => {})
      const rest = { ...state.get().items }
      delete rest[id]
      patch({ feeds, items: rest })
      return { feed, index, items }
    })
  }
  function restore(undo) {
    return serial(async () => {
      if (!undo?.feed || state.get().feeds.some(feed => feed.id === undo.feed.id)) return
      const feeds = [...state.get().feeds]
      feeds.splice(Math.min(undo.index, feeds.length), 0, undo.feed)
      const items = { ...state.get().items, [undo.feed.id]: undo.items }
      await writeItems([undo.feed.id], items)
      await saveFeeds(feeds)
      patch({ feeds, items })
    })
  }
  function rename(owner, id, name) {
    return serial(async () => {
      const clean = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 200)
      const feeds = state.get().feeds.map(feed => feed.id === id && feed.owner === owner ? { ...feed, name: clean === feed.title ? '' : clean } : feed)
      await saveFeeds(feeds)
      patch({ feeds })
    })
  }
  // Order among this profile's feeds; the list shows them in this order.
  function move(owner, id, to) {
    const all = state.get().feeds, mine = all.filter(feed => feed.owner === owner), from = mine.findIndex(feed => feed.id === id)
    const target = Math.max(0, Math.min(mine.length - 1, to))
    if (from < 0 || target === from) return Promise.resolve()
    const [moved] = mine.splice(from, 1)
    mine.splice(target, 0, moved)
    let at = 0
    const feeds = all.map(feed => feed.owner === owner ? mine[at++] : feed)
    patch({ feeds })
    return serial(() => saveFeeds(feeds)).catch(error => patch({ problem: feedMessage(error) }))
  }
  async function refreshOne(owner, id) {
    await load()
    const feed = feedsFor(owner).find(value => value.id === id)
    if (!feed || refreshing.has(id)) return
    refreshing.add(id)
    patch({ refreshing: [...refreshing] })
    let update
    try {
      const cached = (state.get().items[id] || []).length > 0
      const found = await fetchNewsAddress(feedAddress(feed.url), { conditional: cached ? { etag: feed.etag, lastModified: feed.lastModified } : null })
      const now = new Date().toISOString()
      if (found.notModified) update = { fetched: now, refreshed: now, error: '' }
      else if (!found.feed) update = { fetched: now, error: 'That address no longer returns a feed.' }
      else update = { title: found.feed.title, site: found.feed.home || feed.site, format: found.feed.format, fetched: now, refreshed: now, error: '', etag: found.etag, lastModified: found.lastModified, parsed: found.feed.items,
        ...(feed.imported ? { imported: '', ...(!feed.name && feed.imported !== found.feed.title ? { name: feed.imported } : {}) } : {}) }
    } catch (error) { update = { fetched: new Date().toISOString(), error: feedMessage(error) } }
    finally { refreshing.delete(id) }
    await serial(async () => {
      if (!state.get().feeds.some(value => value.id === id)) { patch({ refreshing: [...refreshing] }); return }
      const { parsed, ...fields } = update
      let items = state.get().items, marks = null
      if (parsed) {
        const capped = capNewsItems({ ...items, [id]: merge(id, items[id] || [], parsed) }, state.get().read, state.get().starred)
        await writeItems(new Set([id, ...capped.changed]), capped.items)
        items = capped.items
        if (capped.changed.size > 1 || capped.changed.size && !capped.changed.has(id)) marks = pruneMarks(items)
      }
      const feeds = state.get().feeds.map(value => value.id === id ? { ...value, ...fields } : value)
      await saveFeeds(feeds)
      patch({ feeds, items, refreshing: [...refreshing], ...(marks || {}) })
      if (marks) void saveState()
    }).catch(error => patch({ problem: feedMessage(error), refreshing: [...refreshing] }))
  }
  // A small pool; `isOpen` is asked before each feed, so closing the tab starts no more.
  async function refreshMany(owner, ids, isOpen = () => true) {
    const waiting = [...ids]
    const worker = async () => { while (waiting.length && isOpen()) await refreshOne(owner, waiting.shift()) }
    await Promise.all(Array.from({ length: Math.min(NEWS_LIMITS.concurrency, waiting.length) }, worker))
  }
  const isStale = feed => !(Date.now() - Date.parse(feed.fetched || 0) < NEWS_LIMITS.stale)
  async function refreshStale(owner, isOpen) { await load(); return refreshMany(owner, feedsFor(owner).filter(isStale).map(feed => feed.id), isOpen) }
  function setRead(ids, value) {
    const read = { ...state.get().read }
    let changed = false
    for (const id of ids) { if (value && !read[id]) { read[id] = Date.now(); changed = true } else if (!value && read[id]) { delete read[id]; changed = true } }
    if (!changed) return
    patch({ read })
    void saveState()
  }
  function toggleStar(id) {
    const starred = { ...state.get().starred }
    if (starred[id]) delete starred[id]; else starred[id] = Date.now()
    patch({ starred })
    void saveState()
  }
  async function fetchFull(owner, feedId, itemId) {
    const feed = feedsFor(owner).find(value => value.id === feedId), item = (state.get().items[feedId] || []).find(value => value.id === itemId)
    if (!feed || !item) feedFail('That article is no longer in News.')
    if (!item.link) feedFail('This article has no web address to fetch.')
    const page = await fetchArticlePage(item.link)
    const full = { html: page.html, words: page.words, quality: page.quality, title: page.title, byline: page.byline, date: page.date, url: page.url, at: new Date().toISOString() }
    await serial(async () => {
      const list = state.get().items[feedId]
      if (!list) return
      const capped = capNewsItems({ ...state.get().items, [feedId]: list.map(value => value.id === itemId ? { ...value, full } : value) }, state.get().read, state.get().starred)
      await writeItems(new Set([feedId, ...capped.changed]), capped.items)
      patch({ items: capped.items })
    })
    return full
  }
  return { state, load, add, addMany, remove, restore, rename, move, refreshOne, refreshMany, refreshStale, setRead, toggleStar, fetchFull, feedsFor, isStale,
    isRefreshing: id => refreshing.has(id), inspect: fetchNewsAddress }
}

// ── News, the page.
const NEWS_WINDOW = 120
const NEWS_SHOW = [['all', 'All articles'], ['unread', 'Unread'], ['starred', 'Starred']]
function mediaView() {
  try {
    const raw = String(window.location.hash || '').replace(/^#/, ''), at = raw.indexOf('?')
    const view = at < 0 ? '' : new URLSearchParams(raw.slice(at + 1)).get('view')
    return { radio: 'stations', episodes: 'episodes', news: 'news' }[view] || null
  } catch { return null }
}
const newsDate = item => { const time = Date.parse(item.published || '') || Date.parse(item.seen || ''); return time ? new Date(time) : null }
const timeOf = date => date ? date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : ''
function dayLabel(date, now = new Date()) {
  if (!date) return 'Date unavailable'
  const start = value => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime()
  const days = Math.round((start(now) - start(date)) / 86400000)
  if (days === 0) return 'Today'
  if (days === 1) return 'Yesterday'
  return date.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', ...(date.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) })
}
function whenText(iso) {
  const date = iso ? new Date(iso) : null
  if (!date || !Number.isFinite(date.getTime())) return ''
  const today = new Date().toDateString() === date.toDateString()
  return today ? timeOf(date) : `${date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}, ${timeOf(date)}`
}
const feedName = feed => feed.name || feed.title
const hostOf = address => { try { return new URL(address).hostname.replace(/^www\./, '') } catch { return '' } }
// Shortcuts never fire while typing: fields, selects and editable text keep their keys.
const isTyping = node => !!(node instanceof Element && (node.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])') || node.isContentEditable))

// Article HTML: built by buildArticle into this element, never assigned as markup.
// A link opens outside the app, the way the plugin opens every outside link.
function SafeArticle({ html, base, ctx, className = 'hn-body' }) {
  const ref = useRef(null)
  useEffect(() => { ref.current?.replaceChildren(buildArticle(html, base)) }, [html, base])
  const follow = event => {
    const link = event.target instanceof Element ? event.target.closest('a[href]') : null
    if (!link || !ref.current?.contains(link)) return
    event.preventDefault()
    const href = newsAddress(link.getAttribute('href'))
    if (href && event.type === 'click') void ctx.os?.openExternal?.(href)
  }
  return jsx('div', { ref, className, onClick: follow, onAuxClick: follow })
}

function NewsRow({ row, index, focused, withFeed, lead = false, onOpen, onStar, onFocus }) {
  const date = newsDate(row), from = withFeed ? row.feed : row.author, tab = focused ? 0 : -1, time = timeOf(date)
  const star = jsx(IconAction, { icon: 'star', className: 'hn-star rd-star', tabIndex: tab, 'aria-pressed': row.starred, label: `${row.starred ? 'Unstar' : 'Star'} ${row.title}`, title: row.starred ? 'Unstar (s)' : 'Star (s)', onClick: onStar })
  const dot = jsx('i', { className: 'hn-dot', title: row.isRead ? undefined : 'Unread', 'aria-hidden': true })
  const shared = { 'data-news-index': index, 'data-read': row.isRead ? 'true' : 'false', tabIndex: tab, 'aria-label': `${row.isRead ? '' : 'Unread. '}${row.title}. ${[from, time].filter(Boolean).join(', ')}`,
    onFocus, onClick: event => { if (!(event.target instanceof Element && event.target.closest('button'))) onOpen() } }
  if (lead) return jsxs('article', { ...shared, className: 'hn-row hn-lead', children: [
    jsx('h2', { className: 'hn-row-title', children: row.title }),
    row.summary && jsx('p', { className: 'hn-row-sum', children: row.summary }),
    jsxs('div', { children: [dot, jsx('span', { className: 'hn-row-meta', children: [from, dayLabel(date) === dayLabel(new Date()) ? time : `${dayLabel(date)}, ${time}`].filter(Boolean).join(', ') }), star] })
  ] })
  return jsxs('article', { ...shared, className: 'hn-row rd-row', title: row.title, children: [
    jsx('span', { className: 'rd-mark', children: dot }),
    jsx('h3', { className: 'hn-row-title', children: row.title }),
    jsx('p', { className: 'hn-row-sum', children: row.summary }),
    jsx('span', { className: 'rd-fact hn-row-from', children: from }), jsx('span', { className: 'rd-fact rd-day', children: time }), star
  ] })
}

function ArticleView({ row, feed, news, owner, ctx, onBack, onStep, canPrevious, canNext, onRead, onStar, onOriginal }) {
  const [phase, setPhase] = useState({ step: 'idle' }), run = useRef(0)
  useEffect(() => { run.current++; setPhase({ step: 'idle' }) }, [row.id])
  const full = row.full || null, site = hostOf(full?.url || row.link)
  const fetchFull = async () => {
    const token = ++run.current
    setPhase({ step: 'fetching' })
    try { await news.fetchFull(owner, row.feedId, row.id); if (token === run.current) setPhase({ step: 'idle' }) }
    catch (error) { if (token === run.current) setPhase({ step: 'error', message: feedMessage(error) }) }
  }
  const original = row.link ? jsx(TextAction, { onClick: onOriginal, children: 'Open original' }) : null
  const date = newsDate(row), byline = [row.author || full?.byline, date ? `${date.toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })}, ${timeOf(date)}` : ''].filter(Boolean).join(' · ')
  let body
  if (full && full.quality !== 'none') body = [
    jsxs('p', { className: 'hn-note', 'data-tone': full.quality === 'partial' ? 'warn' : undefined, role: 'status', children: full.quality === 'partial'
      ? [`Only part of this article was found on ${site} (${plural(full.words, 'word')}). It may be behind a sign-in or drawn by scripts. `, original]
      : [`Fetched from ${site}, ${plural(full.words, 'word')}. `, original] }, 'note'),
    jsx(SafeArticle, { html: full.html, base: full.url, ctx }, 'full')
  ]
  else if (row.content) body = [jsx(SafeArticle, { html: row.content, base: row.link || feed?.url, ctx }, 'content')]
  else body = [
    jsx(SafeArticle, { html: row.summaryHtml || textAsHtml(row.summary), base: row.link || feed?.url, ctx, className: 'hn-body hn-summary' }, 'summary'),
    jsx('p', { className: 'hn-note', 'data-tone': phase.step === 'error' || full?.quality === 'none' ? 'warn' : undefined, role: phase.step === 'error' ? 'alert' : 'status', children:
      phase.step === 'fetching' ? `Fetching the article from ${site}…`
      : phase.step === 'error' ? [`${phase.message} `, original]
      : full?.quality === 'none' ? [`No article text could be found on ${site}. The page may need a sign-in or scripts to show it. `, original]
      : !row.link ? `${feed ? feedName(feed) : 'This feed'} sends only a summary, and no address for the article.`
      : [`${feed ? feedName(feed) : 'This feed'} sends only a summary. `, original, ' ', jsx(TextAction, { onClick: fetchFull, children: 'Fetch full article' })] }, 'only')
  ]
  return jsxs('article', { className: 'hn-reader', 'aria-label': row.title, children: [
    jsxs('div', { className: 'hn-bar', role: 'toolbar', 'aria-label': 'Article', children: [
      jsx(IconAction, { icon: 'back', label: 'Back to the list', title: 'Back to the list (Escape)', onClick: onBack }),
      jsx(IconAction, { icon: 'up', label: 'Previous article', title: 'Previous article (k)', disabled: !canPrevious, onClick: () => onStep(-1) }),
      jsx(IconAction, { icon: 'down', label: 'Next article', title: 'Next article (j)', disabled: !canNext, onClick: () => onStep(1) }),
      jsx('span', { className: 'hel-grow', 'aria-hidden': true }),
      jsx(IconAction, { icon: 'star', className: 'hn-star', 'aria-pressed': row.starred, label: row.starred ? 'Unstar' : 'Star', title: row.starred ? 'Unstar (s)' : 'Star (s)', onClick: onStar }),
      jsx(IconAction, { icon: row.isRead ? 'unread' : 'check', label: row.isRead ? 'Mark as unread' : 'Mark as read', title: row.isRead ? 'Mark as unread (m)' : 'Mark as read (m)', onClick: onRead }),
      jsx(IconAction, { icon: 'external', label: 'Open original', title: row.link ? 'Open original (o)' : 'This article has no address', disabled: !row.link, onClick: onOriginal })
    ] }),
    jsx('p', { className: 'hn-kicker', children: feed ? feedName(feed) : row.feed }),
    jsx('h1', { className: 'hn-title', children: row.title }),
    byline && jsx('p', { className: 'hn-byline', children: byline }),
    ...body
  ] })
}

// Add feed for News: one field; a feed address, or a site that links to feeds.
function NewsAddFeed({ player, owner, onAdded, onPodcast, onClose }) {
  const [text, setText] = useState(''), [phase, setPhase] = useState({ step: 'edit' }), input = useRef(null), run = useRef(0)
  useEffect(() => { input.current?.focus(); return () => { run.current++ } }, [])
  const fail = message => setPhase({ step: 'error', message })
  const inNews = (url, title) => player.news.feedsFor(owner).some(feed => sameAddress(feed.url, url) || title && feed.title.trim().toLowerCase() === title.trim().toLowerCase())
  const check = async raw => {
    const token = ++run.current
    let url
    try { url = feedAddress(raw) } catch (error) { fail(feedMessage(error)); return }
    if (inNews(url.href)) { fail('That feed is already in News.'); return }
    setPhase({ step: 'checking', host: url.hostname })
    try {
      const found = await player.news.inspect(url)
      if (token !== run.current) return
      if (found.site) { found.options.length ? setPhase({ step: 'choose', options: found.options, host: url.hostname }) : fail('That page does not point to any feed.'); return }
      if (inNews(found.url, found.feed.title)) { fail(`“${found.feed.title}” is already in News.`); return }
      if (found.feed.kind === 'podcast') { setPhase({ step: 'podcast', feed: found.feed, podcast: found.podcast, url: url.href }); return }
      setPhase({ step: 'confirm', feed: found.feed, url: url.href, etag: found.etag, lastModified: found.lastModified })
    } catch (error) { if (token === run.current) fail(feedMessage(error)) }
  }
  const save = async () => {
    const token = ++run.current, { feed, url, etag, lastModified } = phase
    setPhase({ ...phase, step: 'saving' })
    try { const record = await player.news.add(owner, { url, parsed: feed, etag, lastModified }); if (token === run.current) onAdded(record) }
    catch (error) { if (token === run.current) fail(feedMessage(error)) }
  }
  // A podcast pasted here belongs in Podcasts.
  const toPodcasts = async () => {
    const token = ++run.current, { podcast, url } = phase
    if (!podcast) { fail('That podcast could not be read for Podcasts.'); return }
    if (player.feeds.feedsFor(owner).some(feed => sameAddress(feed.url, url))) { fail('That show is already in Podcasts.'); return }
    setPhase({ ...phase, step: 'saving' })
    try { const record = await player.feeds.add(owner, { url, parsed: podcast }); if (token === run.current) onPodcast(record) }
    catch (error) { if (token === run.current) fail(feedMessage(error)) }
  }
  const busy = phase.step === 'checking' || phase.step === 'saving'
  const kept = feed => { const full = feed.items.filter(item => item.content).length; return !feed.items.length ? '' : full === feed.items.length ? 'full text' : full ? 'full text for some' : 'summaries only' }
  const line = phase.step === 'checking' ? `Checking ${phase.host}…`
    : phase.step === 'choose' ? `${phase.host} lists ${plural(phase.options.length, 'feed')}. Choose one:`
    : phase.step === 'confirm' ? [phase.feed.title, plural(phase.feed.total, 'article'), phase.feed.format, kept(phase.feed)].filter(Boolean).join(' · ')
    : phase.step === 'podcast' ? `${phase.feed.title} is a podcast with ${plural(phase.feed.total, 'episode')}. Podcasts are kept under Podcasts.`
    : phase.step === 'saving' ? `Adding ${phase.feed.title}…`
    : phase.step === 'error' ? phase.message
    : 'The address of a news feed (RSS, Atom or JSON Feed), or of a site that links to one.'
  return jsxs('form', { className: 'hel-addfeed', 'aria-label': 'Add a news feed', 'data-step': phase.step === 'podcast' ? 'news' : phase.step, noValidate: true,
    onSubmit: event => { event.preventDefault(); if (phase.step === 'confirm') void save(); else if (!busy && phase.step !== 'podcast') void check(text) },
    onKeyDown: event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose() } }, children: [
      jsxs('div', { className: 'hel-addrow', children: [
        jsx('label', { className: 'hel-addfield', children: jsx('input', { ref: input, type: 'text', inputMode: 'url', autoComplete: 'off', spellCheck: false, value: text, disabled: busy, placeholder: 'Feed or site address, https://…',
          'aria-label': 'News feed or site address', title: 'News feed or site address', onChange: event => { setText(event.target.value); if (!['edit', 'checking', 'saving'].includes(phase.step)) setPhase({ step: 'edit' }) } }) }),
        phase.step === 'confirm' ? jsx(IconAction, { type: 'submit', icon: 'check', label: 'Add this feed to News' })
          : phase.step === 'podcast' ? jsx(TextAction, { onClick: toPodcasts, children: 'Add to Podcasts' })
          : jsx(IconAction, { type: 'submit', icon: 'go', className: busy ? 'hel-spin' : '', label: 'Look up this address', disabled: busy || !text.trim() }),
        jsx(IconAction, { icon: 'close', label: 'Cancel', onClick: onClose })
      ] }),
      jsx('p', { className: 'hel-addline', role: phase.step === 'error' ? 'alert' : 'status', children: line }),
      phase.step === 'choose' && jsx('ul', { className: 'hel-addoptions', children: phase.options.map(option => jsx('li', { children: jsxs('button', { type: 'button', className: 'hel-addoption', onClick: () => { setText(option.url); void check(option.url) }, children: [
        jsx('span', { children: option.title || `${option.type} feed` }), jsx('small', { children: `${option.type} · ${option.url}${inNews(option.url) ? ' · already in News' : ''}` })
      ] }) }, option.url)) })
    ] })
}

// Feeds: rename, remove (Undo in the page's notice line), reorder by dragging or
// with the arrow keys on a row's handle.
function NewsFeeds({ feeds, items, news, owner, onRemove, onClose }) {
  const [renaming, setRenaming] = useState(null), [draft, setDraft] = useState(''), [dragging, setDragging] = useState(null), refocus = useRef(null), listRef = useRef(null)
  useEffect(() => {
    if (!refocus.current) return
    const node = listRef.current?.querySelector(`[data-feed-id="${refocus.current.id}"] ${refocus.current.part}`)
    refocus.current = null
    node?.focus()
  })
  const move = (id, to) => { refocus.current = { id, part: '.hn-grip' }; void news.move(owner, id, to) }
  const commit = feed => { const name = draft.trim(); setRenaming(null); refocus.current = { id: feed.id, part: '.hn-rename' }; if (name && name !== feedName(feed)) void news.rename(owner, feed.id, name) }
  return jsxs('section', { className: 'hn-feeds', 'aria-label': 'Feeds', children: [
    jsxs('h3', { className: 'hel-month hel-month-static', children: [jsx('span', { children: 'Feeds' }), jsxs('span', { className: 'hn-feeds-head', children: [jsx('span', { className: 'hel-month-count', children: plural(feeds.length, 'feed') }), jsx(IconAction, { icon: 'close', label: 'Close feeds', onClick: onClose })] })] }),
    !feeds.length && jsx('p', { className: 'hel-empty', children: 'No feeds yet.' }),
    jsx('ul', { ref: listRef, className: 'hn-feed-list', children: feeds.map((feed, index) => {
      const name = feedName(feed), count = (items[feed.id] || []).length
      const meta = feed.error ? `Not refreshed: ${feed.error}` : [hostOf(feed.url), plural(count, 'article'), feed.refreshed ? `updated ${whenText(feed.refreshed)}` : news.isRefreshing(feed.id) ? 'fetching…' : 'not fetched yet'].filter(Boolean).join(' · ')
      return jsxs('li', { className: 'hn-feed', 'data-feed-id': feed.id, 'data-dragging': dragging === feed.id ? 'true' : undefined, draggable: renaming !== feed.id,
        onDragStart: event => { event.dataTransfer.setData('text/plain', feed.id); event.dataTransfer.effectAllowed = 'move'; setDragging(feed.id) },
        onDragOver: event => { if (dragging) { event.preventDefault(); event.dataTransfer.dropEffect = 'move' } },
        onDrop: event => { event.preventDefault(); const id = dragging || event.dataTransfer.getData('text/plain'); setDragging(null); if (id && id !== feed.id) void news.move(owner, id, index) },
        onDragEnd: () => setDragging(null), children: [
          jsx('button', { type: 'button', className: 'hel-icon-act hn-grip', 'aria-label': `Move ${name}, ${index + 1} of ${feeds.length}`, title: 'Drag to reorder, or use the arrow keys',
            onKeyDown: event => {
              const to = event.key === 'ArrowUp' ? index - 1 : event.key === 'ArrowDown' ? index + 1 : event.key === 'Home' ? 0 : event.key === 'End' ? feeds.length - 1 : null
              if (to === null) return
              event.preventDefault(); move(feed.id, to)
            }, children: jsx(Icon, { name: 'grip' }) }),
          jsxs('div', { className: 'hn-feed-copy', children: [
            renaming === feed.id
              ? jsx('label', { className: 'hel-addfield hn-rename-field', children: jsx('input', { autoFocus: true, value: draft, maxLength: 200, 'aria-label': `New name for ${name}`, onChange: event => setDraft(event.target.value), onBlur: () => commit(feed),
                onKeyDown: event => { if (event.key === 'Enter') { event.preventDefault(); commit(feed) } else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setRenaming(null); refocus.current = { id: feed.id, part: '.hn-rename' } } } }) })
              : jsx('span', { className: 'hn-feed-name', children: name }),
            jsx('span', { className: 'hn-feed-meta', 'data-error': feed.error ? 'true' : undefined, children: meta })
          ] }),
          jsx(IconAction, { icon: 'pencil', className: 'hn-rename', label: `Rename ${name}`, title: 'Rename', onClick: () => { setDraft(name); setRenaming(feed.id) } }),
          jsx(IconAction, { icon: 'bin', label: `Remove ${name}`, title: 'Remove', onClick: () => onRemove(feed) })
        ] }, feed.id)
    }) })
  ] })
}

function NewsView({ player, owner, ctx, initialFeed = null, onPodcastAdded }) {
  const news = player.news, s = useValue(news.state)
  const [feedId, setFeedId] = useState(initialFeed), [show, setShow] = useState('all'), [query, setQuery] = useState(''), [kept, setKept] = useState(() => new Set())
  const [panel, setPanel] = useState(null), [menu, setMenu] = useState(false), [error, setError] = useState(''), [openId, setOpenId] = useState(null), [focus, setFocus] = useState(-1), [limit, setLimit] = useState(NEWS_WINDOW)
  const [notice, setNotice] = useState(() => { const feed = initialFeed && news.state.get().feeds.find(value => value.id === initialFeed); return feed ? { text: `Added ${feedName(feed)} to News.` } : null })
  const root = useRef(null), fileRef = useRef(null), moreRef = useRef(null), wantFocus = useRef(null), alive = useRef(true), listTop = useRef(0), keys = useRef({})
  // Opening the tab refreshes feeds not fetched for 30 minutes. Closing it lets the
  // fetches under way finish and starts no more; nothing is left scheduled.
  useEffect(() => {
    alive.current = true
    void news.load().then(() => { if (alive.current) return news.refreshStale(owner, () => alive.current) })
    return () => { alive.current = false }
  }, [news, owner])
  const feeds = s.feeds.filter(feed => feed.owner === owner), byId = new Map(feeds.map(feed => [feed.id, feed]))
  const selected = feedId ? byId.get(feedId) || null : null
  useEffect(() => { if (feedId && s.loaded && !byId.has(feedId)) setFeedId(null) })
  const scoped = []
  for (const feed of feeds) if (!selected || feed.id === selected.id) for (const item of s.items[feed.id] || []) scoped.push({ ...item, feedId: feed.id, feed: feedName(feed), isRead: !!s.read[item.id], starred: !!s.starred[item.id] })
  const q = query.trim().toLocaleLowerCase()
  const sorted = scoped.filter(row => (show === 'all' || show === 'unread' && (!row.isRead || kept.has(row.id)) || show === 'starred' && (row.starred || kept.has(row.id))) && (!q || row.title.toLocaleLowerCase().includes(q)))
    .sort((a, b) => (newsDate(b)?.getTime() || 0) - (newsDate(a)?.getTime() || 0) || a.title.localeCompare(b.title))
  const filterKey = [owner, feedId, show, q].join('\u0001')
  // The newest story not yet read leads. Once it is opened it keeps its place, so the page is as it was on coming back.
  const held = useRef({}), leads = show === 'all' && !q
  if (held.current.key !== filterKey) held.current = { key: filterKey, id: null }
  const first = leads ? sorted.find(row => row.id === held.current.id && row.isRead) || sorted.find(row => !row.isRead) || null : null
  held.current.id = first?.id || null
  const visible = first ? [first, ...sorted.filter(row => row !== first)] : sorted
  useEffect(() => { setLimit(NEWS_WINDOW); setFocus(-1); setKept(new Set()) }, [filterKey])
  const current = openId ? scoped.find(row => row.id === openId) || null : null
  useEffect(() => { if (openId && s.loaded && !current) setOpenId(null) })
  const scroller = () => root.current?.closest('[data-media-scroll]') || root.current?.closest('.hermes-episode-library') || null
  // Focus follows j/k and the arrows; the row scrolls into view under the sticky day heading.
  useEffect(() => {
    if (wantFocus.current === null || openId) return
    const node = root.current?.querySelector(`[data-news-index="${wantFocus.current}"]`)
    if (!node) return
    wantFocus.current = null
    node.focus({ preventScroll: true })
    node.scrollIntoView({ block: 'nearest' })
  })
  const focusRow = index => {
    if (!visible.length) return
    const target = Math.max(0, Math.min(visible.length - 1, index))
    if (target >= limit) setLimit(Math.ceil((target + 1) / NEWS_WINDOW) * NEWS_WINDOW)
    setFocus(target)
    wantFocus.current = target
  }
  const keep = id => { if (show !== 'all') setKept(old => new Set(old).add(id)) }
  const openRow = index => {
    const row = visible[index]
    if (!row) return
    if (!openId) listTop.current = scroller()?.scrollTop || 0
    setFocus(index); setOpenId(row.id)
    if (!row.isRead) { keep(row.id); news.setRead([row.id], true) }
    const node = scroller(); if (node) node.scrollTop = 0
  }
  const back = () => {
    const index = visible.findIndex(row => row.id === openId)
    setOpenId(null)
    wantFocus.current = index >= 0 ? index : Math.max(0, focus)
    requestAnimationFrame(() => { const node = scroller(); if (node) node.scrollTop = listTop.current })
  }
  const toggleRead = row => { if (!row) return; if (!row.isRead) keep(row.id); news.setRead([row.id], !row.isRead) }
  const toggleStar = row => { if (!row) return; if (row.starred) keep(row.id); news.toggleStar(row.id) }
  const openOriginal = row => { if (row?.link) void ctx.os?.openExternal?.(row.link) }
  const step = delta => { const index = visible.findIndex(row => row.id === openId); if (index >= 0 && visible[index + delta]) openRow(index + delta) }
  keys.current = { visible, focus, openId, current, menu, panel, focusRow, openRow, back, toggleRead, toggleStar, openOriginal, step }
  useEffect(() => {
    const onKey = event => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || event.isComposing || isTyping(event.target)) return
      const node = root.current, active = document.activeElement
      if (!node?.isConnected) return
      const area = node.closest('.hel-root') || node
      if (active && active !== document.body && !area.contains(active)) return
      if (event.target instanceof Element && event.target.closest('[role=menu]')) return
      const k = keys.current, key = event.key.length === 1 ? event.key.toLowerCase() : event.key
      const onRowIndex = event.target instanceof Element ? event.target.closest('[data-news-index]')?.dataset.newsIndex : undefined
      const index = onRowIndex !== undefined ? Number(onRowIndex) : k.focus
      const row = k.openId ? k.current : k.visible[index]
      if (k.openId) {
        if (key === 'Escape') k.back()
        else if (key === 'j') k.step(1)
        else if (key === 'k') k.step(-1)
        else if (key === 'm') k.toggleRead(row)
        else if (key === 's') k.toggleStar(row)
        else if (key === 'o') k.openOriginal(row)
        else return
      } else {
        if (key === 'j' || key === 'ArrowDown') k.focusRow(index < 0 ? 0 : index + 1)
        else if (key === 'k' || key === 'ArrowUp') k.focusRow(index < 0 ? 0 : index - 1)
        // Enter on a button (Star, a filter, a menu) is that button's; on a row it opens the article.
        else if (key === 'Enter') { if (event.target instanceof Element && event.target.closest('button, a, summary')) return; if (index < 0) return; k.openRow(index) }
        else if (key === 'm') k.toggleRead(row)
        else if (key === 's') k.toggleStar(row)
        else if (key === 'o') k.openOriginal(row)
        else return
      }
      event.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  // The More list closes on Escape, a pick, or a press outside it.
  useEffect(() => {
    if (!menu) return
    const away = event => { if (!(event.target instanceof Element && event.target.closest('.hn-menu-wrap'))) setMenu(false) }
    document.addEventListener('pointerdown', away)
    root.current?.querySelector('.hn-menu [role=menuitem]')?.focus()
    return () => document.removeEventListener('pointerdown', away)
  }, [menu])
  const menuKeys = event => {
    const items = [...event.currentTarget.querySelectorAll('[role=menuitem]')], at = items.indexOf(document.activeElement)
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setMenu(false); moreRef.current?.focus() }
    else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); items[(at + (event.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus() }
    else if (event.key === 'Tab') setMenu(false)
  }
  const refreshing = feeds.some(feed => s.refreshing.includes(feed.id) && (!selected || feed.id === selected.id))
  const refresh = () => { setError(''); void news.refreshMany(owner, (selected ? [selected] : feeds).map(feed => feed.id), () => alive.current) }
  const importFile = async file => {
    if (!file) return
    setError(''); setNotice(null)
    try {
      if (file.size > NEWS_LIMITS.opmlBytes) feedFail('That OPML file is larger than 1 MB, the most Hermes reads.')
      const parsed = parseOpml(await file.text())
      const { added, skipped } = await news.addMany(owner, parsed.feeds)
      const parts = [added.length ? `Imported ${plural(added.length, 'feed')}.` : 'No new feeds in that file.', skipped.length ? `${plural(skipped.length, 'feed')} already in News.` : '',
        parsed.refused.length ? `${plural(parsed.refused.length, 'address', 'addresses')} refused: ${parsed.refused[0].reason}` : '']
      setNotice({ text: parts.filter(Boolean).join(' ') })
      if (added.length) void news.refreshMany(owner, added.map(feed => feed.id), () => alive.current)
    } catch (e) { setError(feedMessage(e)) }
  }
  const exportFile = () => {
    const link = document.createElement('a')
    link.href = `data:text/x-opml;charset=utf-8,${encodeURIComponent(buildOpml(feeds))}`
    link.download = 'hermes-news.opml'
    document.body.append(link); link.click(); link.remove()
    setNotice({ text: `Exported ${plural(feeds.length, 'feed')} as hermes-news.opml.` })
  }
  const removeFeed = async feed => {
    setError('')
    try { const undo = await news.remove(owner, feed.id); if (undo) setNotice({ text: `Removed ${feedName(feed)}.`, undo }) }
    catch (e) { setError(feedMessage(e)) }
  }
  const pickMenu = action => { setMenu(false); action() }
  const filtered = !!(q || show !== 'all')
  const clearFilters = () => { setQuery(''); setShow('all') }
  const shown = visible.slice(0, limit)
  const groups = []
  for (let index = first ? 1 : 0; index < shown.length; index++) {
    const label = dayLabel(newsDate(shown[index])), last = groups[groups.length - 1]
    if (last && last.label === label) last.items.push(index); else groups.push({ label, items: [index] })
  }
  const counts = new Map()
  for (const row of visible) { if (row === first) continue; const label = dayLabel(newsDate(row)); counts.set(label, (counts.get(label) || 0) + 1) }
  const roving = focus >= 0 && focus < shown.length ? focus : 0
  const anyRefreshing = feeds.some(feed => s.refreshing.includes(feed.id))
  const emptyLine = !s.loaded ? jsx('p', { className: 'hel-empty', role: 'status', children: 'Loading News…' })
    : !feeds.length ? jsxs('p', { className: 'hel-empty', children: ['No news feeds yet. Add one by its address or a site’s address, or bring your Articles subscriptions over: export them from Articles as OPML and import the file here. ',
      panel !== 'add' && jsx(TextAction, { onClick: () => setPanel('add'), children: 'Add feed' }), ' ', jsx(TextAction, { onClick: () => fileRef.current?.click(), children: 'Import OPML' })] })
    : !scoped.length ? jsx('p', { className: 'hel-empty', role: 'status', children: selected?.error ? `${feedName(selected)} could not be refreshed. ${selected.error}` : refreshing || anyRefreshing ? 'Fetching articles…' : 'No articles yet.' })
    : !visible.length ? jsxs('p', { className: 'hel-empty', children: [show === 'unread' && !q ? 'Nothing unread. ' : show === 'starred' && !q ? 'Nothing starred yet. ' : 'No articles match. ', jsx(TextAction, { onClick: clearFilters, children: show !== 'all' && !q ? 'Show all articles' : 'Clear filters' })] })
    : null
  const noticeLine = notice && jsxs('p', { className: 'hel-note', role: 'status', children: [`${notice.text} `, notice.undo && jsx(TextAction, { onClick: async () => { const undo = notice.undo; setNotice(null); try { await news.restore(undo); setNotice({ text: `${feedName(undo.feed)} is back.` }) } catch (e) { setError(feedMessage(e)) } }, children: 'Undo' })] })
  const fileInput = jsx('input', { ref: fileRef, type: 'file', accept: '.opml,.xml,text/xml,text/x-opml,application/xml', hidden: true, 'aria-hidden': true, tabIndex: -1, onChange: event => { const file = event.target.files?.[0]; event.target.value = ''; void importFile(file) } })
  if (current) return jsxs('div', { ref: root, className: 'hn', children: [fileInput, jsx(ArticleView, { row: current, feed: byId.get(current.feedId), news, owner, ctx,
    onBack: back, onStep: step, canPrevious: visible.findIndex(row => row.id === openId) > 0, canNext: (() => { const at = visible.findIndex(row => row.id === openId); return at >= 0 && at < visible.length - 1 })(),
    onRead: () => toggleRead(current), onStar: () => toggleStar(current), onOriginal: () => openOriginal(current) })] })
  const rowOf = (index, lead = false) => { const row = shown[index]; return jsx(NewsRow, { row, index, lead, focused: index === roving, withFeed: !selected, onFocus: event => { if (event.target === event.currentTarget) setFocus(index) },
    onOpen: () => openRow(index), onStar: () => toggleStar(row) }, row.id) }
  const picks = feeds.length > 0 && [
    filtered && jsx('span', { className: 'hel-shown', role: 'status', children: `${visible.length} of ${scoped.length} shown` }, 'shown'), filtered && jsx(TextAction, { onClick: clearFilters, children: 'Clear filters' }, 'clear'),
    jsx(Pick, { label: 'Feed', value: selected?.id || '', onChange: value => setFeedId(value || null), options: [['', 'All feeds'], ...feeds.map(feed => [feed.id, feed.error ? `${feedName(feed)} (not refreshed)` : feedName(feed)])] }, 'feed'),
    jsx(Pick, { label: 'Show', value: show, onChange: setShow, options: NEWS_SHOW }, 'show'),
    jsx(IconAction, { icon: 'checks', label: 'Mark all shown as read', disabled: !visible.some(row => !row.isRead), onClick: () => { const ids = visible.filter(row => !row.isRead).map(row => row.id); for (const id of ids) keep(id); news.setRead(ids, true) } }, 'mark')
  ]
  const part = (label, count, rows, at) => jsx(PagePart, { name: label, count, picks: at === 0 && picks, children: rows }, `${label}:${at}`)
  return jsxs('div', { ref: root, className: 'hn rd', children: [
    fileInput,
    jsxs('div', { className: 'rd-tools hel-acts', children: [
      feeds.length > 0 && jsx(PageSearch, { label: selected ? `Search article titles in ${feedName(selected)}` : 'Search article titles', placeholder: 'Find an article', value: query, onChange: setQuery }),
      jsx(IconAction, { icon: 'plus', label: 'Add feed', 'aria-expanded': panel === 'add', onClick: () => setPanel(panel === 'add' ? null : 'add') }),
      jsx(IconAction, { icon: 'refresh', className: refreshing ? 'hel-spin' : '', label: refreshing ? 'Refreshing' : selected ? `Refresh ${feedName(selected)}` : 'Refresh all feeds', title: refreshing ? 'Refreshing' : 'Refresh', disabled: refreshing || !feeds.length, onClick: refresh }),
      jsxs('span', { className: 'hn-menu-wrap', children: [
        jsx('button', { ref: moreRef, type: 'button', className: 'hel-icon-act', 'aria-label': 'More', title: 'More', 'aria-haspopup': 'menu', 'aria-expanded': menu, onClick: () => setMenu(!menu), children: jsx(Icon, { name: 'more' }) }),
        menu && jsxs('div', { className: 'hn-menu', role: 'menu', 'aria-label': 'More', onKeyDown: menuKeys, children: [
          jsxs('button', { type: 'button', role: 'menuitem', onClick: () => pickMenu(() => setPanel(panel === 'feeds' ? null : 'feeds')), children: [jsx(Icon, { name: 'list' }), jsx('span', { children: panel === 'feeds' ? 'Hide feeds' : 'Manage feeds' })] }),
          jsx('hr', { 'aria-hidden': true }),
          jsxs('button', { type: 'button', role: 'menuitem', onClick: () => pickMenu(() => fileRef.current?.click()), children: [jsx(Icon, { name: 'download' }), jsx('span', { children: 'Import OPML…' })] }),
          jsxs('button', { type: 'button', role: 'menuitem', disabled: !feeds.length, onClick: () => pickMenu(exportFile), children: [jsx(Icon, { name: 'export' }), jsx('span', { children: 'Export OPML' })] })
        ] })
      ] })
    ] }),
    panel === 'add' && jsx(NewsAddFeed, { player, owner, onClose: () => setPanel(null),
      onAdded: record => { setPanel(null); setFeedId(record.id); setShow('all'); setQuery(''); setNotice({ text: `Added ${feedName(record)}.` }) },
      onPodcast: record => { setPanel(null); onPodcastAdded?.(record) } }),
    panel === 'feeds' && jsx(NewsFeeds, { feeds, items: s.items, news, owner, onRemove: removeFeed, onClose: () => setPanel(null) }),
    noticeLine,
    error && jsx('p', { className: 'hel-error', role: 'alert', children: error }),
    selected?.error && scoped.length > 0 && jsx('p', { className: 'rd-note hn-feed-problem', role: 'status', children: `Last refresh failed. ${selected.error}` }),
    jsxs('div', { className: 'hn-list', role: 'region', 'aria-label': 'Articles', children: [
      first && rowOf(0, true),
      ...groups.map((group, at) => part(group.label, counts.get(group.label), group.items.map(index => rowOf(index)), at)),
      !groups.length && feeds.length > 0 && part('Articles', visible.length, emptyLine, 0),
      !feeds.length && emptyLine,
      limit < visible.length && jsx('p', { className: 'hel-window', children: jsx(TextAction, { onClick: () => setLimit(value => value + NEWS_WINDOW), children: `Show ${plural(Math.min(NEWS_WINDOW, visible.length - limit), 'more article')}` }) })
    ] })
  ] })
}
// END NEWS READER

// BEGIN SIDEBAR AUDIO
// The Audio section of the Workspace sidebar: what is on, one meter, the controls for it, then what to put on next.
// These are the player's only controls: nothing sits in the status bar. What is playing goes on while the sidebar is closed.
const SIDEBAR_SHOWS = () => { const root = document.documentElement; return root.getAttribute('data-pm-details') === 'true' && root.getAttribute('data-pm-session-chat') !== 'false' }
function useSidebarShows(player) {
  const [shows, setShows] = useState(SIDEBAR_SHOWS)
  useEffect(() => {
    const look = () => setShows(SIDEBAR_SHOWS())
    const watch = new MutationObserver(look)
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-pm-details', 'data-pm-session-chat'] })
    look()
    return () => watch.disconnect()
  }, [])
  useEffect(() => { player.open.set(false) }, [shows, player])
  return shows
}
// Fine bars about a centre line, from the sound itself. A stream that cannot be measured gets a small swell passing
// along the line instead, and nothing playing is the line at rest.
function Meter({ player, live }) {
  const ref = useRef(null), mode = useValue(player.meterMode)
  useEffect(() => {
    const canvas = ref.current, pen = canvas.getContext('2d'), motion = matchMedia('(prefers-reduced-motion: reduce)')
    let columns = 0, height = 0, ratio = 1, levels = [], step = 0
    const draw = () => {
      pen.setTransform(ratio, 0, 0, ratio, 0, 0); pen.clearRect(0, 0, columns * 4, height)
      pen.fillStyle = getComputedStyle(canvas).color
      for (let i = 0; i < columns; i++) { const size = Math.max(1, Math.round((levels[i] || 0) * height)); pen.globalAlpha = size > 1 ? 1 : .38; pen.fillRect(i * 4, (height - size) / 2, 2, size) }
    }
    const fit = () => { ratio = devicePixelRatio || 1; columns = Math.max(8, Math.floor((canvas.clientWidth + 2) / 4)); height = canvas.clientHeight; canvas.width = Math.round(canvas.clientWidth * ratio); canvas.height = Math.round(height * ratio); levels = Array(columns).fill(0); draw() }
    const size = new ResizeObserver(fit); size.observe(canvas); fit()
    const still = () => !live || motion.matches
    const loop = createBudgetedLoop(() => {
      if (still()) return
      if (mode === 'activity') { const at = step++ / 3 % (columns + 16) - 8; levels = levels.map((_, i) => { const off = Math.abs(i - at); return off < 7 ? .5 * Math.cos(off / 7 * Math.PI / 2) ** 2 : 0 }) }
      else { const now = player.waveform(columns); levels = levels.map((value, i) => value + ((now[i] || 0) - value) * (now[i] > value ? .7 : .28)) }
      draw()
    }, { fps: 30, pauseWhenUnfocused: false, idleWhen: still })
    const settle = () => { levels = levels.map(() => 0); draw(); loop.wake() }
    motion.addEventListener('change', settle)
    return () => { size.disconnect(); motion.removeEventListener('change', settle); loop.dispose(); }
  }, [live, mode, player])
  return jsx('canvas', { ref, className: 'aud-meter', 'data-live': live, 'aria-hidden': true })
}
const SKIP = { back: 'M11.5 7.5H15a5 5 0 1 1-4.6 7M11.5 4.2 8.2 7.5l3.3 3.3', ahead: 'M12.5 7.5H9a5 5 0 1 0 4.6 7M12.5 4.2l3.3 3.3-3.3 3.3', previous: 'M17.5 6.5v11L9 12zM6.5 6.5v11', next: 'M6.5 6.5v11L15 12zM17.5 6.5v11', volume: 'M4.5 9.8v4.4h3l4 3.3V6.5l-4 3.3zM15 9.5a3.6 3.6 0 0 1 0 5M17.5 7a7 7 0 0 1 0 10', muted: 'M4.5 9.8v4.4h3l4 3.3V6.5l-4 3.3zM15.5 9.8l4.4 4.4M19.9 9.8l-4.4 4.4' }
function AudButton({ d, label, className = '', busy = false, ...rest }) {
  return jsx('button', { type: 'button', className: `aud-act ${className}`, 'aria-label': label, title: label, ...rest,
    children: busy ? jsx(GlyphSpinner, { ariaLabel: label }) : jsx('svg', { viewBox: '0 0 24 24', 'aria-hidden': true, focusable: 'false', children: jsx('path', { d }) }) })
}
function AudRow({ title, sub, hint = title, on, playing, label, icon, cover, ...rest }) {
  return jsx('li', { children: jsxs('button', { type: 'button', className: 'aud-row', 'aria-current': on ? 'true' : undefined, 'aria-label': label, title: hint, ...rest, children: [
    jsx('span', { className: 'aud-row-mark', 'aria-hidden': true, children: on && playing ? jsxs('i', { className: 'aud-beat', children: [jsx('b', {}), jsx('b', {}), jsx('b', {})] }) : cover ? jsx(Cover, { ...cover, size: 20 }) : jsx('svg', { className: icon ? 'aud-line' : undefined, viewBox: '0 0 24 24', children: jsx('path', { d: ICON[icon || 'play'] }) }) }),
    jsxs('span', { className: 'aud-row-copy', children: [jsx('span', { className: 'aud-row-title', children: title }), sub && jsx('span', { className: 'aud-row-sub', children: sub })] })
  ] }) })
}
function RadioPicks({ player }) {
  const favorites = useValue(player.favorites), station = useValue(player.station), status = useValue(player.status), episode = useValue(player.episode)
  const all = uniqueStations([...favorites, ...PRESETS]), picks = all.slice(0, 5)
  // The station on air is always in the list, without moving the others.
  if (!picks.some(item => sameStation(item, station))) picks.splice(4, 1, station)
  return jsx('ul', { className: 'aud-list', children: picks.map(item => {
    const on = !episode && sameStation(item, station), playing = on && (status === 'live' || status === 'connecting')
    return jsx(AudRow, { title: item.name, hint: [item.name, item.provider].filter(Boolean).join(', '), on, playing, label: `${playing ? 'Pause' : 'Play'} ${item.name}`, onClick: () => on ? player.toggle() : void player.play(item) }, item.id)
  }) })
}
// The shows, by name; a press opens the side view on its episodes, as a playlist does on its songs.
function ShowPicks({ player, browse }) {
  const profile = useValue(host.state.profile), connection = useValue(host.state.connectionId), owner = JSON.stringify([connection || 'local', profile])
  const active = useValue(player.episode), status = useValue(player.status), kept = useValue(player.feeds.state)
  useEffect(() => { void player.feeds.refreshStale(owner) }, [owner, player])
  const list = useQuery({ queryKey: ['pm-radio-podcasts', 'library', owner], queryFn: () => libraryRequest('list', owner), staleTime: 0, retry: false, refetchOnWindowFocus: false })
  useEffect(() => { const refresh = event => { if (event.detail?.owner === owner) void list.refetch?.() }; window.addEventListener('hermes-rss-library-changed', refresh); return () => window.removeEventListener('hermes-rss-library-changed', refresh) }, [owner, list.refetch])
  const rows = [...(list.data?.episodes || []), ...player.feeds.rows(owner)], shows = showsOf(rows, player.feeds.feedsFor(owner)), playing = rows.find(row => row.id === active?.id)?.feedId
  if (!shows.length && kept.loaded) return jsx('ul', { className: 'aud-list', children: jsx(AudRow, { icon: 'plus', title: 'Find a show', label: 'Find a show', onClick: () => host.navigate('/media?tab=podcasts') }) })
  if (!shows.length) return jsx('p', { className: 'aud-note', children: 'Finding your shows…' })
  return jsx('ul', { className: 'aud-list', children: shows.slice(0, 8).map(show => jsx(AudRow, { title: show.title, hint: `${show.title}, ${plural(show.count, 'episode')}`, label: `Episodes of ${show.title}`, on: playing === show.id, playing: status === 'playing', cover: { art: kept.art[show.id], title: show.title }, 'data-side-view': '', onClick: () => browse(show) }, show.id)) })
}
// The starred playlists; a press opens the side view on its songs. Up to eight; the rest are a press on All music away.
function MusicPicks({ player, browse }) {
  const store = player.playlists, s = useValue(store.state), control = useValue(store.control), episode = useValue(player.episode), status = useValue(player.status)
  const on = list => s.taste?.list === list.id && episode?.id === `song:${s.taste.song}`
  useEffect(() => { void store.load() }, [store])
  const picks = store.starred().slice(0, 8)
  if (!s.loaded) return null
  return jsxs('div', { children: [
    picks.length > 0 && jsx('ul', { className: 'aud-list', children: picks.map(list => jsx(AudRow, { title: list.title, hint: [list.title, playlistFacts(list)].filter(Boolean).join(', '), label: `Songs of ${list.title}`, on: on(list), playing: status === 'playing', cover: { art: s.art[list.id], title: list.title }, 'data-side-view': '', onClick: () => browse(list) }, list.id)) }),
    !picks.length && (s.lists.length ? jsx('p', { className: 'aud-note', children: 'Star a playlist to keep it here.' })
      : jsx('ul', { className: 'aud-list', children: jsx(AudRow, { icon: 'plus', title: 'Add a playlist', label: 'Add a playlist', onClick: () => host.navigate('/media?tab=music') }) })),
    control && jsx('div', { className: 'aud-mac', children: jsx(MacMusicPicks, { player, browse }) })
  ] })
}
function MacMusicPicks({ player, browse }) {
  const music = useMacMusic(player.music), quiet = work => { try { Promise.resolve(work()).catch(() => {}) } catch {} }
  if (!music.connected) return jsxs('div', { children: [jsx('p', { className: 'aud-note', children: music.error || 'Play from the Music app on this Mac.' }), jsx('button', { type: 'button', className: 'aud-more', disabled: music.pending, onClick: () => quiet(() => player.music.connect()), children: music.pending ? 'Connecting…' : 'Connect Music' })] })
  if (!music.selected.length) return jsx('p', { className: 'aud-note', children: 'Choose the playlists to keep here in the library.' })
  return jsx('ul', { className: 'aud-list', children: music.selected.slice(0, 5).map(list => jsx(AudRow, { title: list.name, on: music.owned?.playlistId === list.id, playing: music.owned?.playlistId === list.id && music.now?.state === 'playing', label: `Open ${list.name}`, onClick: () => { browse(); quiet(() => player.music.browse(list.id)) } }, list.id)) })
}
const SOURCES = [['stations', 'Radio', 'All stations'], ['episodes', 'Podcasts', 'All podcasts'], ['music', 'Music', 'All music']]
function SidebarAudio({ player, ctx }) {
  const t = usePluginI18n(ID)
  const shows = useSidebarShows(player)
  const station = useValue(player.station), status = useValue(player.status), episode = useValue(player.episode), position = useValue(player.position), volume = useValue(player.volume), open = useValue(player.open), libraryTab = useValue(player.libraryTab)
  const music = useMacMusic(player.music), onAir = useOnAir(player, ctx)
  const [source, setSource] = useState(() => { const kept = ctx.storage.get('sidebar.source', 'stations'); return SOURCES.some(([id]) => id === kept) ? kept : 'stations' })
  const video = useRef(null)
  useEffect(() => shows ? player.mountVideo(video.current) : undefined, [player, episode, shows])
  const pick = id => { setSource(id); ctx.storage.set('sidebar.source', id) }
  const browse = list => { player.libraryTab.set(source); player.sideList.set(list ? { tab: source, id: list.id } : null); player.open.set(true) }
  const active = status === 'live' || status === 'playing' || status === 'connecting', busy = status === 'connecting', failed = status === 'error'
  const native = music.connected && !active && music.owned && music.now?.trackId === music.owned.trackId ? music.now : null
  const playing = native ? native.state === 'playing' : active
  const control = (action, value) => { void player.music.control(action, value).catch(() => {}) }
  const title = native ? native.title : episode ? episode.title : station.name
  const under = failed ? (episode ? `This ${episode.id.startsWith('site:') ? 'recording' : 'episode'} stopped. Press play to try again.` : 'This station is not answering. Press play to try again.')
    : native ? native.artist : episode ? episode.show || null : status === 'elsewhere' ? 'Playing in another window'
    : onAir.title ? jsxs('span', { children: [onAir.artist && (onAir.url ? jsx('a', { href: onAir.url, target: '_blank', rel: 'noopener noreferrer', title: `About ${onAir.artist}`, onClick: event => { event.preventDefault(); void ctx.os.openExternal(onAir.url) }, children: onAir.artist }) : onAir.artist), onAir.artist && ', ', onAir.title] })
    : station.provider || t('liveRadio')
  const span = native ? { time: native.time, duration: native.duration } : episode ? position : null
  const picture = !native && episode?.picture
  const seek = value => native ? control('seek', value) : player.seek(value)
  const song = !native && episode?.whole
  const step = by => native ? control(by > 0 ? 'next' : 'previous') : song ? player.skip(by) : episode ? player.seek(position.time + (by > 0 ? 30 : -15)) : player.step(by)
  const names = native ? ['Previous track', 'Next track'] : song ? ['Previous song', 'Next song'] : episode ? ['Back 15 seconds', 'Ahead 30 seconds'] : ['Previous station', 'Next station']
  const verb = failed ? 'Try again' : playing ? 'Pause' : 'Play'
  return jsxs('div', { className: 'aud', 'data-tour': 'radio-player', 'data-radio-status': status, children: [
    jsxs('div', { className: 'aud-now', role: 'group', 'aria-label': t('nowPlaying'), 'data-art': picture ? '' : undefined, children: [
      picture && jsx('img', { className: 'aud-art', src: picture, alt: '', onError: event => { event.currentTarget.hidden = true } }, picture),
      jsxs('div', { children: [
        jsx('p', { className: 'aud-title', title, children: title }),
        under && jsx('p', { className: 'aud-under', role: 'status', children: under })
      ] })
    ] }),
    jsx('div', { ref: video, className: 'aud-video' }),
    jsx(Meter, { player, live: status === 'live' || status === 'playing' }),
    span && jsxs('div', { className: 'aud-seek', children: [
      jsx('input', { type: 'range', className: 'aud-range', style: rangeFill(span.time, span.duration), min: 0, max: span.duration || 0, step: 1, value: Math.min(span.time, span.duration || 0), disabled: !span.duration, 'aria-label': 'Place in what is playing', 'aria-valuetext': `${clock(span.time)} of ${clock(span.duration)}`, onChange: event => seek(Number(event.target.value)) }),
      jsxs('div', { className: 'aud-times', children: [jsx('span', { children: clock(span.time) }), jsx('span', { children: span.duration ? `-${clock(span.duration - span.time)}` : '' })] })
    ] }),
    jsxs('div', { className: 'aud-controls', children: [
      jsx(AudButton, { d: episode && !native && !song ? SKIP.back : SKIP.previous, label: names[0], className: episode && !native && !song ? '' : 'aud-solid', onClick: () => step(-1) }),
      jsx(AudButton, { d: playing ? ICON.pause : ICON.play, label: `${verb}: ${title}`, className: `aud-play ${playing ? '' : 'aud-solid'}`, busy, onClick: () => native ? control(playing ? 'pause' : 'resume') : player.toggle() }),
      jsx(AudButton, { d: episode && !native && !song ? SKIP.ahead : SKIP.next, label: names[1], className: episode && !native && !song ? '' : 'aud-solid', onClick: () => step(1) }),
      jsxs('div', { className: 'aud-volume', children: [
        jsx(AudButton, { d: (native ? native.volume : volume) ? SKIP.volume : SKIP.muted, label: volume ? 'Mute' : 'Unmute', disabled: Boolean(native), onClick: player.mute }),
        jsx('input', { type: 'range', className: 'aud-range', style: rangeFill(native ? native.volume : volume, 100), min: 0, max: 100, step: 1, value: native ? native.volume : volume, 'aria-label': t('volume'), onChange: event => native ? control('volume', Number(event.target.value)) : player.setVolume(Number(event.target.value)) })
      ] })
    ] }),
    jsx('div', { className: 'aud-tabs', role: 'tablist', 'aria-label': 'What to play', onKeyDown: event => {
      const at = SOURCES.findIndex(([id]) => id === source), to = event.key === 'ArrowRight' ? (at + 1) % 3 : event.key === 'ArrowLeft' ? (at + 2) % 3 : -1
      if (to < 0) return
      event.preventDefault(); pick(SOURCES[to][0]); event.currentTarget.querySelectorAll('[role=tab]')[to]?.focus()
    }, children: SOURCES.map(([id, name]) => jsx('button', { type: 'button', role: 'tab', 'aria-selected': source === id, tabIndex: source === id ? 0 : -1, onClick: () => pick(id), children: name }, id)) }),
    jsx('div', { role: 'tabpanel', 'aria-label': SOURCES.find(([id]) => id === source)[1], children: source === 'episodes' ? jsx(ShowPicks, { player, browse }) : source === 'music' ? jsx(MusicPicks, { player, browse }) : jsx(RadioPicks, { player }) }),
    jsxs(Popover, { open: shows && open, onOpenChange: value => { if (value) browse(); else player.open.set(false) }, children: [
      jsx(PopoverTrigger, { asChild: true, children: jsx('button', { type: 'button', className: 'aud-more', children: SOURCES.find(([id]) => id === source)[2] }) }),
      jsx(PopoverContent, { side: 'left', align: 'end', sideOffset: 14, className: 'hermes-radio-panel', onInteractOutside: event => { if (event.detail?.originalEvent?.target?.closest?.('[data-side-view]')) event.preventDefault() }, 'aria-label': t('radio'), 'data-tour': 'radio-panel', children: jsx(EpisodeLibrary, { player, ctx, initialTab: libraryTab }) })
    ] })
  ] })
}
// END SIDEBAR AUDIO

export { artistProfile, resolveArtist, trackCredit }
// News internals, exported for the fixture tests (test_news.mjs); the app uses only the default export.
export { buildArticle, extractArticle, parseNewsText, discoverNewsFeeds, parseOpml, buildOpml, isBeacon, capNewsItems, NEWS_LIMITS }

export default {
  id: ID,
  name: 'Radio + Podcasts',
  description: 'Single radio and RSS episode player. Turn off Hermes\'s own Radio while this is on; keeps its saved favorites and station.',
  defaultEnabled: false,
  register(ctx) {
    ctx.i18n.register(LOCALES)
    if(!host.pluginDecisions?.get||!host.pluginDecisions?.listen){host.notify?.({kind:'error',message:'Radio + Podcasts requires desktop plugin-decision support.'});return}
    // Copy only known public radio preferences; leave the original untouched.
    if(!ctx.storage.get('migration.radio.v1',false)){
      for(const key of ['local.station','local.favorites','local.volume']){
        if(ctx.storage.get(key,null)!==null)continue
        try{const raw=window.localStorage.getItem('hermes.plugin.radio.'+key);if(raw!==null)ctx.storage.set(key,JSON.parse(raw))}catch{}
      }
      ctx.storage.set('migration.radio.v1',true)
    }
    let cleanup=null,disposed=false
    const sync=()=>{
      // Hermes's own Radio is off until someone turns it on, so no choice yet means off.
      const allowed=!disposed&&host.pluginDecisions.get().radio!==true
      if(!allowed){cleanup?.();cleanup=null;return}
      if(cleanup)return
      const stops=[]
      const local={...ctx,onDispose:fn=>stops.push(fn),addEventListener:(...args)=>{const stop=ctx.addEventListener(...args);stops.push(stop);return stop}}
      const style=document.createElement('style');style.textContent=CSS;document.head.append(style);stops.push(()=>style.remove())
      const player=createPlayer(local)
      stops.push(installMediaAudioBridge(createMediaAudioBridge(player,local)))
      cleanup=()=>{for(const stop of stops.reverse())if(typeof stop==='function')stop()}
    }
    const unlisten=host.pluginDecisions.listen(sync)
    ctx.onDispose(()=>{disposed=true;unlisten();cleanup?.();cleanup=null})
    sync()
    if(!cleanup)host.notify?.({kind:'info',message:'Disable the bundled Radio plugin to activate Radio + Podcasts. Your original radio preferences are retained.'})
  }
}
