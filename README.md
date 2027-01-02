# Lalao Dômy

The word of game development has changed with this AI AI trends. In just two prompts, I help my 6-year-old to prompt her favorite game Dominoes. Ten years ago, it takes me 5 weekends to design this kind of game.

A dominoes game: one human against one to three computer players, in the browser. No dependencies; needs Node.js 18 or later.

    npm start        # then open http://localhost:3230
    npm test

Set `PORT` or `HOST` to change where it listens (by default only this computer can reach it).

## Rules

- Standard 28-tile double-six set, seven tiles each. Play runs clockwise; you sit at the bottom.
- In the first round the highest double opens (or the heaviest tile if nobody has a double). After that, the previous winner opens with any tile.
- If nothing fits, draw until something does. Pass only when the boneyard is empty. With four players there is no boneyard.
- Playing your last tile wins the round and scores the pips in everyone else's hands. If nobody can move, the lowest hand wins; a tie scores nothing.
- First to 100 points wins the match.

## Code

- `lib/engine.js`: rules and scoring
- `lib/ai.js`: computer players, which only use what a player in that seat could know
- `server.js`: HTTP server and JSON API. Games live in memory, and hidden tiles are never sent to the browser.
- `public/`: the table; `layout.js` arranges the chain and `sound.js` makes the sounds and music and plays the winner announcements in `voice/`
- `tools/make-voices.ps1`: re-records those announcements (Windows only)
