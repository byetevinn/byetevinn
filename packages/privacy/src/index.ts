export {
  publishDataset,
  isApprovedDataset,
  sealApproved,
  loadSealedDataset,
  type PublicationSeal,
  type ApprovedDataset,
  type PublishContext,
  type PublishOptions,
} from './validation/gate.js';
export { PrivacyError, type PrivacyErrorCode, type Diagnostic } from './validation/errors.js';
export {
  DEFAULT_POLICY,
  PolicySchema,
  type DisclosedHistory,
  type DisclosedPeriodEntry,
  type SuppressionEvidence,
  type SuppressionPolicy,
} from './suppression/policy.js';
export { findSensitiveStrings, type Finding } from './validation/scan.js';
export { safePath } from './validation/safe-path.js';
export { escapeXml } from './escaping/xml.js';
export { canonicalDigest, canonicalJson, sealDigest, verifySeal } from './validation/integrity.js';
