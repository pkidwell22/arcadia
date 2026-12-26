// Share one <style data-wb-style> in document.head across Spaces, Book tabs and standalone Ask rails,
// instead of mounting duplicate ~75 KB inline <style> blocks for every open view.
// It stays when the last view leaves, until the plugin itself goes: putting a sheet in or taking one out restyles the
// whole window, and that was paid at every way in and out of Artifacts. Every rule in it names this plugin's elements.
export function headStyle(css) {
  const kept = new Map();
  let held = 0, gone = false;
  // Past the React commit, so that a view still leaving measures a styled page.
  const clear = () => queueMicrotask(() => { if (held) return; for (const el of kept.values()) el.remove(); kept.clear() });
  const retainStyle = doc => {
    if (!kept.get(doc)?.isConnected) {
      // Always an element of this copy's own. After a hot reload the outgoing copy of the plugin still owns the one it
      // made and removes it as it goes; adopting that one left an open Artifacts with no styles at all.
      const el = doc.createElement('style');
      el.setAttribute('data-wb-style','');
      el.textContent = css;
      doc.head.appendChild(el);
      kept.set(doc,el);
    }
    held += 1;
    let left = false;
    return () => { if (left) return; left = true; held -= 1; if (gone && !held) clear() };
  };
  // The plugin goes: now when no view is open, or else with the last one.
  retainStyle.dispose = () => { gone = true; if (!held) clear() };
  return retainStyle;
}
