import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const configPath = path.join(__dirname, 'config.json');
const outDir = path.join(__dirname, 'data');
const outPath = path.join(outDir, 'github.json');

const token = process.env.PROFILE_TOKEN || process.env.GITHUB_TOKEN;
if (!token) {
  console.log('[profile/fetch] Neither PROFILE_TOKEN nor GITHUB_TOKEN is set — skipping fetch and keeping sample/existing data.');
  process.exit(0);
}

const config = JSON.parse(await readFile(configPath, 'utf8'));
const username = config.username;

const query = `
  query($login: String!) {
    user(login: $login) {
      followers {
        totalCount
      }
      repositories(first: 100, ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC, orderBy: { field: PUSHED_AT, direction: DESC }) {
        totalCount
        nodes {
          name
          url
          homepageUrl
          pushedAt
          stargazerCount
          forkCount
          primaryLanguage {
            name
            color
          }
          languages(first: 10, orderBy: { field: SIZE, direction: DESC }) {
            edges {
              size
              node {
                name
                color
              }
            }
          }
        }
      }
      contributionsCollection {
        totalCommitContributions
        totalPullRequestContributions
        totalIssueContributions
        restrictedContributionsCount
        contributionCalendar {
          totalContributions
          weeks {
            contributionDays {
              date
              contributionCount
              weekday
            }
          }
        }
      }
    }
  }
`;

const res = await fetch('https://api.github.com/graphql', {
  method: 'POST',
  headers: {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
    'User-Agent': 'meuphilim-profile-cards',
  },
  body: JSON.stringify({ query, variables: { login: username } }),
});

if (!res.ok) {
  const body = await res.text();
  throw new Error(`GitHub GraphQL error ${res.status}: ${body}`);
}

const json = await res.json();
if (json.errors?.length) {
  throw new Error(`GitHub GraphQL errors: ${JSON.stringify(json.errors)}`);
}

const user = json.data?.user;
if (!user) {
  throw new Error(`User "${username}" not found on GitHub.`);
}

const repos = user.repositories.nodes || [];
const stars = repos.reduce((sum, r) => sum + (r.stargazerCount || 0), 0);

const repoMap = {};
const langTotals = new Map();
for (const repo of repos) {
  repoMap[repo.name] = {
    name: repo.name,
    url: repo.url,
    homepageUrl: repo.homepageUrl || null,
    pushedAt: repo.pushedAt ? repo.pushedAt.slice(0, 7) : null,
    stars: repo.stargazerCount || 0,
    forks: repo.forkCount || 0,
    language: repo.primaryLanguage?.name || null,
    languageColor: repo.primaryLanguage?.color || null,
  };

  for (const edge of repo.languages?.edges || []) {
    const name = edge.node?.name;
    if (!name) continue;
    const prev = langTotals.get(name) || { name, size: 0, color: edge.node.color || '#39FF14' };
    prev.size += edge.size || 0;
    langTotals.set(name, prev);
  }
}

const languages = [...langTotals.values()]
  .sort((a, b) => b.size - a.size)
  .map((l) => ({ name: l.name, size: l.size, color: l.color }));

const days = (user.contributionsCollection.contributionCalendar.weeks || [])
  .flatMap((w) => w.contributionDays || [])
  .sort((a, b) => a.date.localeCompare(b.date));

let longest = { count: 0, start: null, end: null };
let run = 0;
let runStart = null;
for (const d of days) {
  if (d.contributionCount > 0) {
    if (run === 0) runStart = d.date;
    run++;
    if (run > longest.count) {
      longest = { count: run, start: runStart, end: d.date };
    }
  } else {
    run = 0;
    runStart = null;
  }
}

let current = { count: 0, start: null, end: null };
for (let i = days.length - 1; i >= 0; i--) {
  const d = days[i];
  if (d.contributionCount > 0) {
    current.count++;
    if (!current.end) current.end = d.date;
    current.start = d.date;
  } else if (i === days.length - 1) {
    continue;
  } else {
    break;
  }
}

const cc = user.contributionsCollection || {};
const restricted = cc.restrictedContributionsCount || 0;

const output = {
  fetchedAt: new Date().toISOString(),
  username,
  followers: user.followers?.totalCount || 0,
  repos: user.repositories?.totalCount || 0,
  stars,
  commits: (cc.totalCommitContributions || 0) + restricted,
  prs: cc.totalPullRequestContributions || 0,
  issues: cc.totalIssueContributions || 0,
  restrictedContributions: restricted,
  totalContributions: cc.contributionCalendar?.totalContributions || 0,
  streaks: {
    current,
    longest,
  },
  languages,
  repoMap,
  weeks: cc.contributionCalendar?.weeks || [],
};

await mkdir(outDir, { recursive: true });
await writeFile(outPath, JSON.stringify(output, null, 2) + '\n', 'utf8');
console.log(`[profile/fetch] Saved GitHub data (${Object.keys(repoMap).length} repos) to ${outPath}`);
