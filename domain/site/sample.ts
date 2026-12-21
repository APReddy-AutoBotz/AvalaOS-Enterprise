// The figures the homepage gives for the sample case, under its screenshots. They must be what the demo
// shows (public/demo-data/sample.json): sample.test.ts reads the demo the way its pages do and fails when
// a figure here differs. Change the demo, run the test, and correct the figure here.
//
// - sources: the source files on the sample process;
// - plannedDocuments: the documents the sample's delivery plan plans (the others are one click away and
//   are not named in the line);
// - stepsAssessed: the steps its assessment scores (the steps people do today);
// - testCases: the cases in its test pack;
// - boardItems: the items on its Delivery board.
export const SAMPLE_FIGURES = { sources: 5, stepsAssessed: 20, plannedDocuments: ['pdd', 'sdd'], testCases: 32, boardItems: 50 } as const;

/** The small line beside the strip: the screens are the product, the case is made up. */
export const SAMPLE_NOTE = 'Real product screens from an illustrative invoice-processing example.';

/** The strip of the sample's numbers under the homepage's opening (design review, 20 December 2026). */
export function sampleStrip(f: { sources: number; stepsAssessed: number; plannedDocuments: readonly string[]; testCases: number; boardItems: number } = SAMPLE_FIGURES): [number, string][] {
  return [
    [f.sources, f.sources === 1 ? 'source file' : 'source files'],
    [f.stepsAssessed, f.stepsAssessed === 1 ? 'step assessed' : 'steps assessed'],
    [f.plannedDocuments.length, f.plannedDocuments.length === 1 ? 'document planned' : 'documents planned'],
    [f.testCases, f.testCases === 1 ? 'test case' : 'test cases'],
    [f.boardItems, f.boardItems === 1 ? 'board item' : 'board items'],
  ];
}
