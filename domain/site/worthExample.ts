// The homepage's "Is it worth the investment?" example (homepage restructure, 20 December 2026). Its figures are
// typed in for the example and labelled so on the page: the sample case has no labor rate or costs, and Avala OS
// gives no savings figure of its own. What follows from them is worked out by the product's own payback rule
// (domain/assess/payback.ts), so the page cannot show arithmetic the product would not do.
import { paybackOf, PAYBACK_YEARS } from '../assess/payback.ts';

/** What a person would enter: the hours a year automation could take, the cost of an hour, the build and running costs. */
export const WORTH_EXAMPLE = { hours: 2000, rate: 40, build: 60_000, running: 10_000, currency: 'USD' } as const;

const money = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;

/** The example's inputs and results as the page shows them. */
export function worthExample(e: { hours: number; rate: number; build: number; running: number; currency: string } = WORTH_EXAMPLE) {
  const p = paybackOf(
    { computable: true, value: { hours: [e.hours, e.hours], exact: true, basis: 'time_per_case', mid: e.hours, fte: 0, high: 'either', assumedSteps: 0 } },
    { amount: e.rate, currency: e.currency },
    { build: e.build, running: e.running, enteredBy: 'example' },
  );
  if (!p.computable || typeof p.value.months.best !== 'number') throw new Error('The homepage example must give a payback.');
  const months = p.value.months.best;
  return {
    inputs: [
      ['Hours a year automation could take', e.hours.toLocaleString('en-US')],
      ['Labor rate', `${money(e.rate)} an hour`],
      ['Build cost', `${money(e.build)} once`],
      ['Running cost', `${money(e.running)} a year`],
    ] as [string, string][],
    payback: `About ${Math.round(months)} months`,
    value: money(p.value.net3y[0]),
    years: PAYBACK_YEARS,
    months,
  };
}
