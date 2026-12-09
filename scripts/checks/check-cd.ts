import { appendFileSync } from 'node:fs';
import {
  evaluateReleaseCd,
  evaluateReleaseRevalidation,
  hasChangelogReleaseEntry,
  parseReleaseTag,
} from '../lib/cd-eligibility.ts';
import { fetchLastSuccessfulDeployment } from '../lib/cd-baseline.ts';
import {
  fetchPublishedReleases,
  findGenuineFullCiForTarget,
  getPackageVersionAtSha,
  ghJsonResult,
  gitOut,
  toReleaseRecord,
  type GhReleaseApi,
} from '../lib/cd-github.ts';

function runRevalidate(repo: string): void {
  const tagName = (process.env['TAG_NAME'] ?? '').trim();
  const expectedTargetSha = (process.env['TARGET_SHA'] ?? '').trim();
  const githubRef = process.env['GITHUB_REF'] || undefined;
  const githubSha = process.env['GITHUB_SHA'] || undefined;
  const remoteUrl = `https://github.com/${repo}.git`;
  const parsedTag = parseReleaseTag(tagName);
  const peeledLine = parsedTag
    ? (gitOut(['ls-remote', remoteUrl, `refs/tags/${parsedTag.tagName}^{}`]) ?? '')
    : '';
  const remotePeeledSha = peeledLine.split(/\s+/)[0] ?? '';
  const relRes = parsedTag
    ? ghJsonResult<GhReleaseApi>(`repos/${repo}/releases/tags/${parsedTag.tagName}`)
    : null;
  const releaseRecord = relRes?.ok ? toReleaseRecord(relRes.data) : null;
  const mainTipSha =
    (gitOut(['ls-remote', remoteUrl, 'refs/heads/main']) ?? '').split(/\s+/)[0] ?? '';

  const res = evaluateReleaseRevalidation({
    repository: repo,
    githubRef,
    githubSha,
    tagName,
    expectedTargetSha,
    remotePeeledSha,
    releaseRecord,
    publishedReleasesResult: fetchPublishedReleases(repo),
    deploymentBaselineResult: fetchLastSuccessfulDeployment(repo, mainTipSha),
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

const relRes = parsedTag
  ? ghJsonResult<GhReleaseApi>(`repos/${repo}/releases/tags/${parsedTag.tagName}`)
  : null;
const releaseRecord = relRes?.ok ? toReleaseRecord(relRes.data) : null;
const changelogAtSha = targetSha ? (gitOut(['show', `${targetSha}:CHANGELOG.md`]) ?? '') : '';

const decision = evaluateReleaseCd({
  pagesEnabled: process.env['PAGES_ENABLED'] === 'true',
  repository: repo,
  eventName,
  releaseAction: process.env['RELEASE_ACTION'] || undefined,
  githubRef: process.env['GITHUB_REF'] || undefined,
  githubSha: process.env['GITHUB_SHA'] || undefined,
  tagName,
  tagObjectType,
  targetSha,
  releaseRecord,
  packageVersionAtSha: targetSha ? getPackageVersionAtSha(repo, targetSha) : null,
  hasChangelogEntryAtSha:
    Boolean(parsedTag && changelogAtSha) &&
    hasChangelogReleaseEntry(changelogAtSha, parsedTag!.version),
  mainTipSha,
  isAncestorOfMain,
  fullCiRun: targetSha ? findGenuineFullCiForTarget(repo, targetSha, targetTreeSha) : null,
  publishedReleasesResult: fetchPublishedReleases(repo),
  deploymentBaselineResult: fetchLastSuccessfulDeployment(repo, mainTipSha),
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
