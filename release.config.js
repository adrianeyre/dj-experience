// How semantic-release makes a release of DJ Experience (ADR-0062). The Deploy
// workflow runs it on every push to `main`: it reads the commits since the last
// release, and if any of them warrant one it writes the version and the
// Changelog, commits and tags them, and makes a GitHub release.
const CHANGELOG_TITLE = `# Changelog

Every release of DJ Experience, newest first. The version is shown in the site's footer.`;

const date = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

/** @type {import('semantic-release').GlobalConfig} */
export default {
  branches: ['main'],
  plugins: [
    ['@semantic-release/commit-analyzer', { preset: 'conventionalcommits' }],
    [
      '@semantic-release/release-notes-generator',
      {
        preset: 'conventionalcommits',
        // Headings like the Changelog's others: `## 0.1.0 (18 December 2026)`.
        writerOpts: { headerPartial: ({ version }) => `## ${version} (${date.format(new Date())})` },
      },
    ],
    ['@semantic-release/changelog', { changelogFile: 'CHANGELOG.md', changelogTitle: CHANGELOG_TITLE }],
    // Only writes the version, which the site's footer shows. Nothing goes to npm.
    ['@semantic-release/npm', { npmPublish: false, pkgRoot: 'apps/web' }],
    // Its commit message ends in `[skip ci]`: the run that makes the release also deploys it.
    ['@semantic-release/git', { assets: ['CHANGELOG.md', 'apps/web/package.json'] }],
    ['@semantic-release/github', { successComment: false, failComment: false, releasedLabels: false }],
  ],
};
