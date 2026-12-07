// Going back lands where you were. Each screen's scroll is kept per route and comes back on Back, Forward or the phone's
// back gesture (an entry this page has stamped in history.state already; a newly opened one has no state yet), and on a
// move to a shallower screen (a page's own ← link, a tab from a page under it). Anything else opens at the top. The reader
// keeps its own place (the last page read), so it is left to do that.

const ALIAS = { '': 'home', sessions: 'home', me: 'settings' };
const ROOTS = new Set(['home', 'calendar', 'library', 'lists', 'settings']);
const INPUTS = ['wheel', 'touchstart', 'pointerdown', 'keydown'];

// '#/', '#/home' and '#/sessions' are one screen; the query (a search) is not part of it.
export function scrollKey(hash) {
  const [name = '', arg = '', arg2 = ''] = hash.replace(/^#\/?/, '').split('?')[0].split('/');
  return [ALIAS[name] ?? name, arg, arg2].filter(Boolean).join('/');
}
// 0: a tab's own screen; 1: a page opened from one; 2: a page opened from that.
export function depth(key) {
  const [name, arg, arg2] = key.split('/');
  if (ROOTS.has(name) && (name !== 'library' || !arg || arg === 'slides') && (name !== 'calendar' || !arg2)) return 0;
  return ['read', 'view', 'point', 'remove'].includes(name) || arg2 === 'edit' || (name === 'plan' && arg === '-') ? 2 : 1;
}

const scrolls = new Map();
let here = '';
const stamp = () => { try { history.replaceState({ ...(history.state || {}), jc: 1 }, ''); } catch { /* ignore */ } };

// Opens `hash` at the top even when it is a shallower screen (a tag on a paper page shows a new list, not the old one).
export function forgetScroll(hash) { scrolls.delete(scrollKey(hash)); }

export function scrollMemory(view) {
  history.scrollRestoration = 'manual';
  here = scrollKey(location.hash);
  stamp();
  let stopRestore = () => {};
  // Pages paint after their data loads: put the scroll back as the content arrives, until it holds, the person scrolls
  // or taps, or the route changes again.
  function restore(y) {
    const at = here;
    let settle = 0;
    const stop = () => {
      obs.disconnect(); clearTimeout(settle); clearTimeout(cap);
      INPUTS.forEach((e) => removeEventListener(e, stop, true));
      stopRestore = () => {};
    };
    const apply = () => {
      if (here !== at) return stop();
      window.scrollTo(0, y);
      clearTimeout(settle);
      if (Math.abs(scrollY - y) < 2) settle = setTimeout(stop, 600); // there: stop once the page stops changing
    };
    const obs = new MutationObserver(apply);
    obs.observe(view, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
    const cap = setTimeout(stop, 8000);
    INPUTS.forEach((e) => addEventListener(e, stop, { capture: true, passive: true }));
    stopRestore = stop;
    apply();
  }
  return {
    // On hashchange, before the new screen renders: keeps the old screen's scroll, returns where the new one should be.
    leave() {
      stopRestore();
      const from = here, to = scrollKey(location.hash);
      scrolls.set(from, scrollY);
      here = to;
      const traversal = !!history.state?.jc;
      if (!traversal) stamp();
      const back = (traversal || depth(to) < depth(from)) && to !== from && !/^(read|view)(\/|$)/.test(to);
      return back ? scrolls.get(to) || 0 : 0;
    },
    // After render() started: back to `y`, or the top.
    arrive(y) { if (y > 0) restore(y); else window.scrollTo(0, 0); },
  };
}
