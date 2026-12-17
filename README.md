<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/676f2024-cdf3-4e24-a258-720e202a2ad1

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Set the `GEMINI_API_KEY` in [.env.local](.env.local) to your Gemini API key
3. Run the app:
   `npm run dev`

## Status sharing

The web preview and Android app show **Status → + → Text, Photo, Video**. Choosing media opens its preview, where **Share with** shows the saved audience and can open Status Privacy. The web preview demonstrates the flow in the current browser session.

For an existing Android backend, apply `SH-Connect/database/migrations/002_status_audience_and_media.sql` to PostgreSQL before deploying the updated server. Fresh installations can apply `SH-Connect/database/schema.sql`. Status photos and MP4 videos can be up to 20 MB. New statuses save their audience at publication and media is served only through an authenticated, audience-checked endpoint. This status media path is distinct from encrypted chat attachments.
