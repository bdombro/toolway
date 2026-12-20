# OAuth for remote MCP

## Connecting through Toolway

When Claude Code or Cursor connects directly to Figma, the harness handles Figma sign-in. When it connects through Toolway, the gateway handles Figma sign-in. A working direct connection doesn't sign the gateway in, and `toolway login` only signs the CLI into the gateway.

1. Add the remote MCP URL as an HTTP connector and try **Sign in**.
2. Use your own Google, GitHub, or custom provider OAuth client. Configure the Google and GitHub client IDs in the [server environment](../features/configuration.md); for a custom registration, expand **Use my own OAuth client** and enter its client ID, matching secret if required, and any scopes the provider specifies.
3. Register a callback URI on the gateway's normal origin. The default is `<TOOLWAY_URL>/v1/oauth/callback`; an optional `callbackPath` can select another supported local path, including `/callback`. The path must be local and must not contain a query, fragment, traversal, or collide with protected routes. Set `TOOLWAY_URL` to the origin reachable by the browser. The callback requires a signed-in gateway browser session.

Each sign-in creates an opaque, single-use OAuth attempt. The gateway saves that attempt's exact redirect URI and PKCE verifier and uses them for the token exchange, even if configuration changes during sign-in. Start a new attempt after a callback is consumed.

For remote MCP, the encrypted attempt also holds the SDK's discovery metadata so the callback can verify the authorization server it started with. The metadata expires or is consumed with the attempt. Restart a sign-in that was already pending when Toolway upgraded to SDK v2.

## Where sign-in can fail

| What you see | What to check |
| --- | --- |
| `Invalid redirect URI` on the provider page | Compare the requested URI with what the provider accepts for that client ID. Check scheme, hostname, port, and path. Some providers accept more than one loopback port; that doesn't mean they accept another path. |
| Browser can't open the callback | Make sure `TOOLWAY_URL` reaches the gateway's normal listener from the browser. `localhost` means the browser's machine, not a remote gateway host. |
| Callback fails | Check that the signed-in session and callback path match the pending attempt, then start a fresh sign-in. |
| The callback receives a code, but the token exchange says `Client secret is required` | The provider accepted the redirect but rejected client authentication. Use the matching client secret for that registration; the client ID and PKCE challenge can't substitute for it. |

The client ID is public. The secret, when required, is used at the token endpoint, not in the authorization URL. Start a fresh sign-in rather than reusing a captured URL: the client that starts the flow holds the matching PKCE verifier. Keep secrets and tokens out of workspace configs, docs, and command arguments.

See [harnesses](harnesses/README.md) for what we've observed when agents connect directly.
