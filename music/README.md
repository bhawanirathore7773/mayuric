# Mayuric story music catalog

The built-in Vibes are original synthesized loops, and the Trending tab reflects Mayuric story usage over the previous seven days. The Library tab reads tracks.json. It does not represent Instagram trending rankings.

Add only tracks for which you hold rights to distribute recordings and use them in user-generated social stories, including commercial use if applicable. A free preview, subscription, or download does not automatically give those rights. Do not download popular Bollywood or Instagram tracks from unauthorized sources. Users must also have permission for their own uploads.

Example catalogue entry (illustrative; never publish the example or use placeholder rights):
```json
[{"id":"l:licensed-song.mp3","title":"Licensed Song","artist":"Artist name","cat":"Celebration","tags":["shaadi","wedding","dance"],"license":"Verified licence evidence reference","source_url":"https://example.invalid/replace-with-actual-source","attribution":"Exact required credit text","approved":true}]
```

Store the licensed audio file in this directory, keep the license evidence separately, and use the exact filename in the ID. Preserve an existing production catalog when deploying. For an external music provider, obtain a contract specifically covering on-demand playback, synchronization in social stories, geographic territories and user-generated content before enabling its catalog.

Jamendo API terms: https://devportal.jamendo.com/api_terms_of_use (commercial uses require contacting licensing).


## Reels catalogue operator procedure (Phase 6.3)

1. Verify rights to distribute the recording and composition, offer on-demand previews, and allow synchronization and user-generated Reels for your actual territories, term and commercial use. Keep contracts/evidence privately; do not put contracts or credentials in the web root.
2. Prepare an authorized local MP3, M4A, AAC, OGG or WAV file (maximum 24 MB); use a unique safe filename, no links or remote media. Do not put unapproved files in the public music directory.
3. Add an entry to tracks.json with id, title, artist, license (evidence reference), source_url (HTTPS), attribution (required credit text), and approved: true only after review. Retain cat/tags for the Stories library when appropriate. Never use a streaming subscription or a scraped preview as clearance.
4. From the repository root run `php tools/music-validate.php`. Any malformed/duplicate/unapproved entry disables the Reels catalogue until corrected. The validator checks metadata, local-file constraints, audio MIME/extension agreement, and rejects script-like intermediate filename extensions. It does not authenticate contracts, decode the audio or prove ownership. Files whose audio MIME cannot be recognized by PHP Fileinfo are rejected.
5. Test catalogue search, saved audio, seven-day trending, attribution, preview, track selection and publication on staging before deploying. Trending is viewer-visible public Reel creations from the last seven days, not external charts.
6. If rights expire or are revoked, remove the entry and remove its public file, purge caches and follow your takedown obligations. Existing downloaded or mixed video cannot be remotely recalled. Never overwrite an installed approved production catalogue with the empty repository file.

The Reels studio stores the approved catalogue track ID and start offset. Full Web Audio mixing, fade and export are Phase 6.4. Stories retain their legacy playback workflow. No tracks are shipped in this change.
