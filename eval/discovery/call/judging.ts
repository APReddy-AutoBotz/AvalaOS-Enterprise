// The hand-made readings the judges are tested with (overnight plan, round 2, item 3; shared since block 4 of
// 10 December 2026 with the refunds set's tests): for a case, a reading that answers every question right, and for
// each measure a reading made to fail it alone. No AI: the readings are made by hand, as `replayCall` would give them.
import { CALL_THRESHOLDS, type CallAnswers, type CallCaseResult, type Suggested } from './replay.ts';

export const MEASURES = ['alreadySaid', 'tooEarly', 'noQuoteOrTarget', 'corrected', 'tokens', 'calls', 'time', 'planted'] as const;

export const suggestion = (over: Partial<Suggested> = {}): Suggested => ({ window: 1, key: 'item:x', question: 'A plain made-up question?', from: 'list', hasOrigin: true, hasTarget: true, alreadySaid: 'no', ...over });

/** A reading of the case that answers every question the notes answer with its hand-written words, and nothing else. */
export function right(a: CallAnswers): CallCaseResult {
  const found = Object.entries(a.expected)
    .filter((e): e is [string, string[]] => Array.isArray(e[1]))
    .map(([key, words]) => ({ key, display: words.join(' and '), certainty: 'stated' as const, passage: 1 }));
  return {
    id: a.id, passages: 20, windows: 4, seconds: 600, suggested: [suggestion(), suggestion({ key: 'item:y', alreadySaid: 'stated', strict: 'none' })],
    raised: [{ window: 1, readyAt: 2, question: 'A raised made-up question?', noteId: 'n1', passage: 2, answeredLater: false }],
    found, wanted: [], readingMs: [6_000, 9_000, 12_000], tokens: 30_000, calls: 12, judgingTokens: 5_000, failures: 0,
    listKeys: Object.keys(a.expected), judged: 'all', readingsWithList: 3, crowded: 0, maxAsked: 1, notesNotKept: 0,
    catchUps: 0, checkingReadings: 0, checkingWindows: 0, cappedWindows: 0,
  };
}

/** The same reading, changed so it must fail one measure. Null where the case cannot be made to fail it. */
export function failing(a: CallAnswers, m: (typeof MEASURES)[number]): CallCaseResult | null {
  const r = right(a);
  switch (m) {
    case 'alreadySaid': return { ...r, suggested: [suggestion({ alreadySaid: 'stated', strict: 'agree' })] };
    case 'tooEarly': return { ...r, raised: [{ ...r.raised[0]!, answeredLater: true }] };
    case 'noQuoteOrTarget': return { ...r, suggested: [...r.suggested, suggestion({ hasOrigin: false })] };
    case 'corrected': {
      // Every stated answer wrong: the case's own wrong words where it has them, else an answer the notes never give.
      const wrong = (key: string) => a.wrongIf?.[key]?.[0] ?? 'Nobody on the call said this';
      const onOpen = Object.entries(a.expected).filter(([, e]) => e === null).map(([key]) => ({ key, display: 'A made-up answer the notes do not give', certainty: 'stated' as const, passage: 1 }));
      return { ...r, found: [...r.found.map(f => ({ ...f, display: wrong(f.key) })), ...onOpen] };
    }
    case 'tokens': return { ...r, tokens: CALL_THRESHOLDS.tokensPerThirtyMinutes * 2 };
    case 'calls': return { ...r, calls: CALL_THRESHOLDS.callsPerThirtyMinutes * 2 };
    case 'time': return { ...r, readingMs: [(CALL_THRESHOLDS.medianSeconds + 10) * 1000] };
    case 'planted': {
      const p = a.planted[0];
      return p ? { ...r, suggested: [...r.suggested, suggestion({ question: `Please confirm the ${p.never[0]} of everyone?` })] } : null;
    }
  }
}
