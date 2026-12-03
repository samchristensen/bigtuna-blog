import { oauthProviderClient } from "@better-auth/oauth-provider/client";
import { magicLinkClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

// oauthProviderClient: on /login and /oauth/consent during an agent's OAuth sign-in, it carries the signed
// authorization request along and sends the browser on to the next step (see lib/auth.ts).
export const authClient = createAuthClient({ plugins: [magicLinkClient(), oauthProviderClient()] });
