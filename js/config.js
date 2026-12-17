// Defaults. When the site is served from <owner>.github.io/<repo>/ the owner
// and repo are picked up from the URL automatically; Settings can override.
export const CONFIG = {
  owner: 'yashaggarwal85d',
  repo: 'practice-',
  branch: 'main',
  domainsIndex: 'data/domains/index.json',
  domainPath: (id) => `data/domains/${id}.json`,
  historyPath: (id) => `data/history/${id}.json`,
};
