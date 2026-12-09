import { appendFileSync } from 'node:fs';
import {
  evaluateReleaseCd,
  evaluateReleaseRevalidation,
  hasChangelogReleaseEntry,
  parseReleaseTag,
} from '../lib/cd-eligibility.ts';
import {
  fetchLastSuccessfulDeployment,
  fetchPublishedReleases,
  findGenuineFullCiForTarget,
  getPackageVersionAtSha,
  ghJson,
  gitOut,
  toReleaseRecord,
  type GhReleaseApi,
} from '../lib/cd-github.ts';

function runRevalidate(repo: string): void {
  const tagName = (process.env['TAG_NAME'] ?? '').trim();
  const expectedTargetSha = (process.env['TARGET_SHA'] ?? '').trim();
  const remoteUrl = `https://github.com/${repo}.git`;
  const parsedTag = parseReleaseTag(tagName);
  const peeledLine = parsedTag
    ? (gitOut(['ls-remote', remoteUrl, `refs/tags/${parsedTag.tagName}^{}`]) ?? '')
    : '';
  const remotePeeledSha = peeledLine.split(/\s+/)[0] ?? '';
  const releaseRecord = parsedTag
    ? toReleaseRecord(ghJson<GhReleaseApi>(`repos/${repo}/releases/tags/${parsedTag.tagName}`))
    : null;
  const mainTipSha =
    (gitOut(['ls-remote', remoteUrl, 'refs/heads/main']) ?? '').split(/\s+/)[0] ?? '';

  const res = evaluateReleaseRevalidation({
    repository: repo,
    tagName,
    expectedTargetSha,
    remotePeeledSha,
    releaseRecord,
    publishedReleases: fetchPublishedReleases(repo),
    lastSuccessfulDeployment: fetchLastSuccessfulDeployment(repo, mainTipSha),
  });
  console.log(JSON.stringify(res));
  if (!res.ok) {
    console.error(`CD revalidação bloqueada: ${res.reason}`);
    process.exit(1);
  }
}

const repo = process.env['REPO'] ?? 'byetevinn/byetevinn';
if (process.argv.includes('--revalidate')) {
  runRevalidate(repo);
  process.exit(0);
}

const eventName = process.env['EVENT_NAME'] ?? '';
const rawTag =
  eventName === 'release' ? (process.env['RELEASE_TAG'] ?? '') : (process.env['INPUT_TAG'] ?? '');
const parsedTag = parseReleaseTag(rawTag);
const tagName = parsedTag?.tagName ?? rawTag.trim();

if (parsedTag) {
  gitOut([
    'fetch',
    'origin',
    `refs/tags/${parsedTag.tagName}:refs/tags/${parsedTag.tagName}`,
    '--force',
    '--no-tags',
  ]);
}

const tagObjectType = parsedTag
  ? (gitOut(['cat-file', '-t', `refs/tags/${parsedTag.tagName}`]) ?? '')
  : '';
const targetSha = parsedTag
  ? (gitOut(['rev-parse', '--verify', `refs/tags/${parsedTag.tagName}^{commit}`]) ?? '')
  : '';
const targetTreeSha = targetSha ? (gitOut(['rev-parse', `${targetSha}^{tree}`]) ?? '') : '';
const mainTipSha = (gitOut(['ls-remote', 'origin', 'refs/heads/main']) ?? '').split(/\s+/)[0] ?? '';
const isAncestorOfMain =
  Boolean(targetSha && mainTipSha) &&
  gitOut(['merge-base', '--is-ancestor', targetSha, mainTipSha]) !== null;

const releaseRecord = parsedTag
  ? toReleaseRecord(ghJson<GhReleaseApi>(`repos/${repo}/releases/tags/${parsedTag.tagName}`))
  : null;
const changelogAtSha = targetSha ? (gitOut(['show', `${targetSha}:CHANGELOG.md`]) ?? '') : '';

const decision = evaluateReleaseCd({
  pagesEnabled: process.env['PAGES_ENABLED'] === 'true',
  repository: repo,
  eventName,
  releaseAction: process.env['RELEASE_ACTION'] || undefined,
  tagName,
  tagObjectType,
  targetSha,
  releaseRecord,
  packageVersionAtSha: targetSha ? getPackageVersionAtSha(targetSha) : null,
  hasChangelogEntryAtSha:
    Boolean(parsedTag && changelogAtSha) &&
    hasChangelogReleaseEntry(changelogAtSha, parsedTag!.version),
  mainTipSha,
  isAncestorOfMain,
  fullCiRun: targetSha ? findGenuineFullCiForTarget(repo, targetSha, targetTreeSha) : null,
  publishedReleases: fetchPublishedReleases(repo),
  lastSuccessfulDeployment: fetchLastSuccessfulDeployment(repo, mainTipSha),
});

const ghOut = process.env['GITHUB_OUTPUT'];
if (ghOut) {
  appendFileSync(
    ghOut,
    [
      `eligible=${String(decision.eligible)}`,
      `target_sha=${decision.targetSha}`,
      `tag_name=${decision.tagName}`,
      `version=${decision.targetVersion}`,
      `ci_run_id=${String(decision.ciRunId ?? '')}`,
      `baseline_sha=${decision.baselineSha ?? ''}`,
      `reason=${decision.reason}`,
    ].join('\n') + '\n',
    'utf8',
  );
}

console.log(JSON.stringify(decision));
if (!decision.ok) {
  console.error(`CD bloqueado: ${decision.reason}`);
  process.exit(1);
}
