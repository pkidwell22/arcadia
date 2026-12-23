// Autosave for one open Page editor.
//
//   clean(head) → dirty(slot, generation) → draft sent → draft acknowledged → committing → clean(new head)
//                                                                          ↘ conflict (stale_base) or failed
//
// Title, text and refs travel together. A draft is written about 300 ms after typing stops and the
// revision about 1 s after, or at once on flush(). One commit is in flight at a time. Each answer is
// compared with the generation it was sent for, so an old acknowledgement can never make newer typing
// look saved. A commit that failed without an answer is sent again exactly as it was, operation ID
// included; only new text gets a new operation ID. Nothing here ever replaces the user's text.
const same = (a, b) => a.title === b.title && a.markdown === b.markdown && JSON.stringify(a.refs) === JSON.stringify(b.refs);
const tidy = content => ({title:String(content.title ?? ''), markdown:String(content.markdown ?? '').replace(/\r\n?/g,'\n'), refs:[...(content.refs ?? [])].sort((x,y) => (x.refId < y.refId ? -1 : x.refId > y.refId ? 1 : 0))});

export function createAutosave({transport, slot, head, content, newOperationId, onChange = () => {}, timers = {set:(fn,ms) => setTimeout(fn,ms), clear:id => clearTimeout(id)}, draftDelay = 300, commitDelay = 1000}) {
  let current = tidy(content), saved = current, generation = 0, draftAcked = 0, everSaved = false, stopped = false, reopened = false;
  let draftTimer = null, commitTimer = null, draftBusy = null, draftAgain = false, commitBusy = null, committing = null, pending = null, problem = null;
  const emit = () => { if (!stopped) onChange(snapshot()) };
  const cancel = () => { timers.clear(draftTimer); timers.clear(commitTimer); draftTimer = commitTimer = null };
  const titled = () => current.title.trim().length > 0;

  function status() {
    if (problem?.kind === 'conflict') return 'conflict';
    if (commitBusy || draftBusy) return 'saving';
    if (problem) return 'failed';
    if (same(current,saved)) return everSaved ? 'saved' : 'clean';
    if (!titled()) return 'needs_title';
    return draftAcked === generation ? 'draft_kept' : 'dirty';
  }
  function snapshot() {
    return {status:status(), content:current, head, slot, generation, draftAcked, draftKept:generation > 0 && draftAcked === generation,
      dirty:!same(current,saved), problem, operationId:(committing ?? pending)?.operationId ?? null};
  }

  function sendDraft() {
    if (stopped || draftAcked === generation) return draftBusy;
    if (draftBusy) { draftAgain = true; return draftBusy }
    const sent = generation, body = current;
    draftBusy = (async () => {
      try {
        const ack = await transport.putDraft({slot, generation:sent, title:body.title, markdown:body.markdown, refs:body.refs});
        if (!stopped && ack?.accepted && ack.acknowledged === sent) draftAcked = Math.max(draftAcked,sent);
      } catch (error) {
        if (error?.code === 'owner_changed') stopped = true;
        // The slot was closed elsewhere: take a new one once, and send this text to it.
        else if (error?.code === 'unavailable' && transport.openDraft && !reopened) {
          reopened = true;
          try { slot = (await transport.openDraft()).slot; draftAgain = true } catch { /* the commit path reports it */ }
        }
      }
      draftBusy = null;
      if (!stopped && draftAgain) { draftAgain = false; sendDraft() }
      emit();
    })();
    emit();
    return draftBusy;
  }

  function runCommit() {
    if (stopped || problem?.kind === 'conflict') return Promise.resolve();
    if (commitBusy) return commitBusy;
    let job = pending;
    if (!job) {
      if (same(current,saved) || !titled()) return Promise.resolve();
      job = {operationId:newOperationId(), generation, content:current, expectedHead:head};
    }
    pending = null; problem = null; committing = job;
    commitBusy = (async () => {
      if (draftBusy) await draftBusy;
      let failure = null, answer = null;
      try {
        answer = await transport.commit({operationId:job.operationId, expectedHead:job.expectedHead, title:job.content.title.trim(), markdown:job.content.markdown,
          refs:job.content.refs, draftSlot:slot, draftGeneration:job.generation});
      } catch (error) { failure = error ?? {} }
      committing = null; commitBusy = null;
      if (stopped) return;
      if (!failure) {
        head = answer.head; saved = job.content; everSaved = true;
        // Typing that happened while this was in flight is saved next, against the new head.
        if (!same(current,saved)) arm();
      } else if (failure.code === 'owner_changed') stopped = true;
      else if (failure.code === 'stale_base') { problem = {kind:'conflict', message:failure.message, currentHead:failure.detail?.currentHead ?? null}; cancelCommit() }
      else {
        problem = {kind:'failed', message:failure.message || 'The save did not go through.', retryable:failure.retryable !== false, code:failure.code ?? null};
        if (problem.retryable) pending = job;
      }
      emit();
    })();
    emit();
    return commitBusy;
  }
  const cancelCommit = () => { timers.clear(commitTimer); commitTimer = null };
  function arm() {
    timers.clear(draftTimer); draftTimer = timers.set(() => { draftTimer = null; sendDraft() },draftDelay);
    cancelCommit();
    if (problem?.kind !== 'conflict') commitTimer = timers.set(() => { commitTimer = null; runCommit() },commitDelay);
  }

  return {
    snapshot,
    edit(next) {
      const value = tidy(next);
      if (stopped || same(value,current)) return;
      current = value; generation += 1;
      if (problem?.kind === 'failed' && !pending) problem = null;
      arm(); emit();
    },
    // Save now and wait until it has settled: saved, in conflict, or failed with the text still held.
    async flush() {
      const requested = generation;
      cancel();
      if (stopped) return status();
      sendDraft();
      for (let turn = 0; turn < 6; turn++) {
        await runCommit();
        if (stopped || problem || same(current,saved) || !titled()) break;
      }
      if (draftBusy) await draftBusy;
      // An edit can arm its own timers during the last draft wait, after the
      // commit loop has already stopped (for example while adding a title).
      if (generation === requested || same(current,saved)) cancel();
      return status();
    },
    retry() { if (problem?.kind === 'failed') { problem = pending ? problem : null; return this.flush() } return Promise.resolve(status()) },
    stop() { stopped = true; cancel() }
  };
}
