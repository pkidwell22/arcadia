// Share one <style data-wb-style> in document.head across Spaces, Book tabs and standalone Ask rails,
// instead of mounting duplicate ~75 KB inline <style> blocks for every open view.
export function headStyle(css) {
  const headStyles = new WeakMap();
  return function retainStyle(doc) {
    let slot = headStyles.get(doc);
    if (!slot || !slot.el.isConnected) {
      // Always an element of this copy's own. After a hot reload the outgoing copy of the plugin still owns the one it
      // made and removes it as its views leave; adopting that one left an open Artifacts with no styles at all.
      const el = doc.createElement('style');
      el.setAttribute('data-wb-style','');
      el.textContent = css;
      doc.head.appendChild(el);
      slot = {el, refs:0};
      headStyles.set(doc,slot);
    }
    slot.refs += 1;
    return () => {
      slot.refs = Math.max(0,slot.refs - 1);
      // Defer removal past the React unmount commit so child useLayoutEffect cleanups still measure styled layout,
      // and route/tab swaps reuse the same <style> without tearing it down and re-parsing 75 KB of CSS.
      if (slot.refs === 0) queueMicrotask(() => {
        if (slot.refs === 0) { slot.el.remove(); if (headStyles.get(doc) === slot) headStyles.delete(doc) }
      });
    };
  }
}
