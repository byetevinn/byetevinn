export {
  publishDataset,
  type ApprovedDataset,
  type PublishContext,
  type PublishOptions,
} from './gate.js';
export { PrivacyError, type PrivacyErrorCode, type Diagnostic } from './errors.js';
export { DEFAULT_POLICY, PolicySchema, type SuppressionPolicy } from './policy.js';
export { findSensitiveStrings, type Finding } from './scan.js';
export { safePath } from './safe-path.js';
export { escapeXml } from './xml.js';
