// The frame a site is drawn in. In the desktop app that is an iframe holding the document itself. Hermes's web view has a
// policy of its own that every such document inherits, and it runs no inline script: a site would be drawn and do nothing.
// There the SDK's SandboxedFrame is used, which puts the document into a page the gateway serves for guests and passes
// messages both ways. The document, its sandbox and its own no-network policy (html-page.mjs) are the same in both.
import { createElement as h, useCallback, useMemo } from 'react';
import * as sdk from '@hermes/plugin-sdk';
import { arrayBufferToBase64 } from './drive-api.mjs';

export const inWebView = (doc = globalThis.document) => doc?.documentElement?.dataset?.hermesDesktopHost === 'browser';
export const documentUrl = html => `data:text/html;charset=utf-8;base64,${arrayBufferToBase64(new TextEncoder().encode(html).buffer)}`;

// props: an iframe's, with srcDoc (sites.mjs siteFrameProps). frameRef: a ref object for the element.
export function SiteFrame({frameRef, ...props}) {
  const Guest = inWebView() ? sdk.SandboxedFrame : null;
  return Guest ? h(GuestFrame,{Guest, frameRef, ...props}) : h('iframe',{...props, ref:frameRef});
}

function GuestFrame({Guest, frameRef, srcDoc, sandbox, title, className, style, onLoad, referrerPolicy, loading, ...rest}) {
  const src = useMemo(() => documentUrl(srcDoc),[srcDoc]), more = JSON.stringify(rest);
  // SandboxedFrame passes no other attribute on, so they are put on its element.
  const ref = useCallback(node => {
    frameRef.current = node;
    if (node) for (const [name, value] of Object.entries(JSON.parse(more))) node.setAttribute(name === 'tabIndex' ? 'tabindex' : name,String(value));
  },[frameRef,more]);
  return h(Guest,{ref, src, sandbox, title, className, style, onLoad});
}
