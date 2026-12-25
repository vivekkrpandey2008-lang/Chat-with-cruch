# Elomeno7

## Run on your computer

Use Node.js 22 or newer. In this directory run:

    npm ci
    npm run local

Wait for “Chat server running” and open http://localhost:3000. Local mode binds to your computer only. It stores its own database in .local-db. Keep that folder private and use only one local process. This mode does not copy your hosted database.

## Use with other people

For a shared deployment, set DATABASE_URL to your PostgreSQL connection, set NODE_ENV=production, serve over HTTPS with WebSocket support and run npm start. Use the same database as your previous deployment for existing room history. Back up your database first. The server adds members, social_sessions, photos and hearts. Photos are stored in PostgreSQL. Run one server instance for live chat.

## Profiles and photos

A regular profile uses a 90-day browser session. Save the private login code from Profile → Settings before clearing site data or letting your session expire. The first logout also offers this code. Anyone with the code can sign in. Keep it private and separate from chat codes. Replace it from Settings if necessary. Log out ends the current session only. Only Instagram-authorized usernames appear on profiles and posts. Photos and captions posted on Home or Profile are visible to all members, including new signups. A post can be deleted by its author. The plus button in Chats opens a two-person room using a new or existing code. Recent room codes are kept in this browser. For older chats absent from the list, enter the original code in the original browser. Share codes privately. The server receives room codes, which the browser also uses to derive message keys. Do not assume protection from the server.

## Optional Instagram connection

Configure Instagram API with Instagram Login for a Meta app and enable instagram_business_basic and instagram_business_content_publish. Use eligible Instagram professional accounts (Business or Creator). Register the exact HTTPS callback in Meta and set these server environment variables before starting:

- IG_CLIENT_ID — Instagram app ID
- IG_CLIENT_SECRET — Instagram app secret
- IG_REDIRECT_URI — https://your-domain.example/api/instagram/callback

Keep secrets on the server. Use an approved app and any required review or access level for public accounts. Create a website profile first and use Profile → Instagram to authorize an optional account through Instagram. Instagram cannot sign you into this site. Disconnect removes the local association and discards cached credentials. For full revocation, remove app access in Instagram settings. The connected owner can browse a paginated Instagram thumbnail grid in Profile and open originals on Instagram. No Instagram posts are copied to Home. To share a website photo, open your own post and select Share to Instagram. Confirm only if you want the JPEG and caption published. Use a publicly reachable HTTPS origin for the callback and app. Instagram fetches the photo via a temporary URL during the request. A single server instance is required. Deleting a website photo does not delete the Instagram copy. The server keeps the access token in memory for up to 55 minutes. Reconnect after expiry or a server restart. Previously entered, unverified handles are hidden. Manual linking is disabled. This integration needs live testing with your own app before release.

Before public launch, add abuse controls, moderation and storage quotas. The app is intended for small-scale testing.

Friends counts distinct profiles that have exchanged messages in both directions in the same room. Existing rooms count after both participants reopen them with their profiles. Room membership is associated with the first profile recording each device slot. Posts counts website photos only. Instagram media is browsable separately with pagination.
