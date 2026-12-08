/**
 * Seeds the writing assistant's starting agents into Kerby (src/lib/writer-agents.ts): creates the missing
 * `writer/*` prompts, publishes them and labels them `production`; never changes one that exists.
 * Needs KERBY_BASE_URL and KERBY_SEED_KEY (a key with the `admin` scope), from .env.local locally.
 * Production seeds at boot instead (Kerby's api is private to Railway's network): see docs/development.md.
 */
import { seedAgentsFromEnv } from "../src/lib/writer-agents";

seedAgentsFromEnv().then(
  (outcomes) => {
    if (!outcomes) {
      console.error("Set KERBY_SEED_KEY (a Kerby key with the admin scope) and KERBY_BASE_URL.");
      process.exit(1);
    }
    for (const { agent, outcome } of outcomes) console.log(`writer/${agent}: ${outcome}`);
  },
  (error) => {
    console.error(error);
    process.exit(1);
  },
);
