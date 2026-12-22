# semantic-release makes releases in the Deploy workflow

The version in the site's footer and its Changelog were written by hand, and nothing was tagged. We want every merge to `main` to decide by itself whether it's a release, from its commit messages.

**Decision:** the Deploy workflow starts with a **Release** job that runs semantic-release. When the commits since the last tag warrant a release, it commits the new version and Changelog to `main`, tags that commit and makes a GitHub release. The build job then checks out that commit.

- **In Deploy, not its own workflow.** GitHub starts no workflows for a push made with `GITHUB_TOKEN`, so a release made elsewhere would leave the live site showing the old version until the next merge. Getting around that takes a personal access token or a GitHub App, which is a secret to look after.
- **It commits back to `main`.** The footer, the structured data and the Changelog dialog are built from `apps/web/package.json` and `CHANGELOG.md`, so a tag alone wouldn't change the site, or a local build.
- **Versions stay below 1.0.0** until a commit is marked as a breaking change. The hand-made 0.1.0 was tagged by hand, because semantic-release starts at 1.0.0 when it finds no tag. The job can't do it: GitHub refuses a tag from `GITHUB_TOKEN` for a commit whose workflow files differ from `main`'s.
- **Nothing is published to npm.** Its npm plugin only writes the version.

## Consequences

- Commit messages (or a squashed PR's title) are now read by players, in the Changelog.
- If the Release job fails, the site doesn't deploy.
- The release commit skips CI: it changes only the version and the Changelog.
- `main` can't require pull requests or status checks unless the release's push is allowed past them.
