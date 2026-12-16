import type {
  SectionMetrics,
  SectionReview,
  WholeReview
} from './clone-quality'
export const metric = (sectionId = 's1'): SectionMetrics => ({
  sectionId,
  referenceDigest: 'a'.repeat(64),
  renderDigest: 'b'.repeat(64),
  maskedSsim: 0.95,
  maskShare: 0.2,
  detectionComplete: true,
  matches: [
    {
      elementId: 'headline',
      reference: { x: 10, y: 10, width: 100, height: 30 },
      rendered: { x: 10, y: 10, width: 100, height: 30 },
      referenceRadius: 0,
      renderedRadius: 0
    }
  ],
  extra: [],
  edgeMaxDistance: null,
  requiresEdge: false,
  textFitVerified: true,
  productIntegrity: [],
  generatedProductIds: []
})
export const review = (sectionId = 's1'): SectionReview => ({
  sectionId,
  firstImpression: 'Composition matches.',
  details: [
    {
      detail: 'Square CTA',
      status: 'PRESENT',
      evidence: 'The CTA has square corners.'
    }
  ],
  verdict: 'PASS',
  defects: [],
  expectedDifferences: ['Own products']
})
export const whole: WholeReview = {
  sameDesign: 'YES',
  verdict: 'PASS',
  issues: []
}
