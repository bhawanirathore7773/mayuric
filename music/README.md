# Mayuric story music catalog

The built-in Vibes are original synthesized loops, and the Trending tab reflects Mayuric story usage over the previous seven days. The Library tab reads tracks.json. It does not represent Instagram trending rankings.

Add only tracks for which you hold rights to distribute recordings and use them in user-generated social stories, including commercial use if applicable. A free preview, subscription, or download does not automatically give those rights. Do not download popular Bollywood or Instagram tracks from unauthorized sources. Users must also have permission for their own uploads.

Example catalog entry (illustrative, do not publish unless the file and rights exist):
```json
[{"id":"l:licensed-song.mp3","title":"Licensed Song","artist":"Artist name","cat":"Celebration","tags":["shaadi","wedding","dance"],"license":"Your verified license reference"}]
```

Store the licensed audio file in this directory, keep the license evidence separately, and use the exact filename in the ID. Preserve an existing production catalog when deploying. For an external music provider, obtain a contract specifically covering on-demand playback, synchronization in social stories, geographic territories and user-generated content before enabling its catalog.

Jamendo API terms: https://devportal.jamendo.com/api_terms_of_use (commercial uses require contacting licensing).
