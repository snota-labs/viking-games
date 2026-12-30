# Viking Games

1-to-4-player Norse party mini-game collection for Web and iOS (`com.snotalabs.vikinggames`, App ID `6852989095`).

- Web: https://snotalabs.com/viking-games/ (preview: https://preview.snotalabs.com/viking-games/)
- Legal: https://snotalabs.com/viking-games/support/ and https://snotalabs.com/viking-games/privacy/
- Workflows: `.github/workflows/`
- Ops docs: `ops/invariants.md`, `ops/kickoff_prompt.md` and `ops/DEPLOY.md`

## Feedback API

`POST /viking-games/api/feedback` accepts JSON up to `750 KB`:

- `category`: required string in `bug`, `difficulty`, `controls`, `visuals`, `idea` or `other`
- `message`: optional string up to `300` chars
- `context`: optional free-form JSON up to `4 KB` serialized
- `screenshot_png_b64`: optional base64 PNG up to `500 KB` decoded
