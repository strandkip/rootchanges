# Deploying rootchanges

This takes rootchanges from nothing to a Worker that archives the root
zone, as korimako, kereru and whēkau went. It is done once. After
that, every push to `main` that passes the tests is deployed by GitHub
Actions, which applies any new D1 migrations first.

Cloudflare's dashboard changes often, so expect the odd menu to have
moved; korimako's `docs/setup.md` has the long version of the parts
that are the same.

## 1. The bucket

In https://dash.cloudflare.com, **Storage & databases**, **R2 object
storage**, **Create bucket**, named exactly `rootchanges`, location
automatic, default storage class Standard. Leave public access off:
the Worker serves the files.

## 2. The database

**Storage & databases**, **D1 SQL database**, **Create database**,
named exactly `rootchanges`. Its page shows a **Database ID**, a UUID.
It is not a secret: it goes into `wrangler.jsonc` in place of the
zeros, in a commit to this repository (or tell Claude, who will).

## 3. A placeholder Worker called rootchanges

**Compute**, **Workers & Pages**, **Create application**, **Start
with Hello World!**, named exactly `rootchanges`. The first deploy from
GitHub replaces its code.

## 4. The deploy token

The token the Worker's own **Builds** page offers may not reach D1 and
R2, so make one by hand: your profile (top right), **API Tokens**,
**Create Token**, the **Edit Cloudflare Workers** template. Give it
these permissions, adding any the template lacks:

- Account, **Workers Scripts**: Edit
- Account, **Workers R2 Storage**: Edit
- Account, **D1**: Edit

Account resources: the Strandkip account only. Zone resources: none
are needed, since the name is added in the dashboard (step 7). Name it
`rootchanges GitHub Actions deploy`, and copy it: it is shown once.

## 5. The secrets

At https://github.com/strandkip/rootchanges/settings/environments, **New
environment**, named `production`, then **Configure environment**:

1. Under **Deployment branches and tags**, choose **Selected branches and
   tags**, **Add deployment branch or tag rule**, ref type **Branch**, name
   pattern `main`, **Add rule**. Without it, a workflow on any branch could
   use the token.
2. Under **Environment secrets**, **Add environment secret**, twice:

- `CLOUDFLARE_API_TOKEN`: the token from step 4.
- `CLOUDFLARE_ACCOUNT_ID`: the 32 hexadecimal digits after
  `dash.cloudflare.com/` in the address bar.

If https://github.com/strandkip/rootchanges/settings/secrets/actions still has
repository secrets with these names, delete them once a deploy has
worked: a workflow on any branch can use those.

(The review's `LUMO_API_KEY` is an organisation secret, which public
repositories get without doing anything.)

## 6. Merge, and watch it deploy

Merge the pull request (with the database ID in `wrangler.jsonc`).
Under the repository's **Actions** tab, the **CI** run's **test** job
runs, then **deploy**, which applies the schema and deploys. The cron
trigger runs every minute, and polls at the next quarter hour.

## 7. The name

In the `rootchanges` Worker, **Settings**, **Domains & Routes**,
**Add**, **Custom domain**: `rootchanges.org`, and again for
`rootchanges.strandkip.nl`, its first address, which the Worker
redirects to it. A custom domain added in the dashboard survives
wrangler's deploys (found with korimako).

## 8. Check that it works

Within a quarter of an hour, https://rootchanges.org/ should
list the current revision, checked with ZONEMD and DNSSEC, and show
which servers answered. Some will have failed: E and F always, and any
that refuse AXFR or cannot be reached over IPv6 from Cloudflare. If no
revision appears, the front page's recent problems say why.

## 9. Cloudflare Radar, if wanted

Who originates each name server's address is asked of Team Cymru, which
needs nothing, and of Cloudflare Radar, which needs a token (decision
0011). Without one, Radar is not asked. To add one: your profile (top
right), **API Tokens**, **Create Token**, **Create Custom Token**, with
the one permission **Account**, **Radar**, **Read**. Then, in the
`rootchanges` Worker, **Settings**, **Variables and Secrets**, **Add**,
type **Secret**, name `RADAR_TOKEN`, and the token as its value. A
secret added in the dashboard survives wrangler's deploys.
