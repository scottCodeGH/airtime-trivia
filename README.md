# AIRTIME — Pass & Play TV Trivia

A mobile-first TV trivia web game built for **1-player Solo** runs or **2–4 player physical iPhone handoffs**, powered by live television series, cast, episode, and viewer rating data from the [TVMaze API](https://www.tvmaze.com/api).

## Features

- **Live TVMaze Search**: Search and add any television series on TVMaze on the fly, or start immediately with 8 bundled starter series (*Breaking Bad*, *Stranger Things*, *Severance*, *The Office*, *Game of Thrones*, *The Last of Us*, *Friends*, and *Ted Lasso*).
- **1P Solo & 2–4P Pass & Play**:
  - **1P Solo**: Instant question-to-question flow with Critic Ranks (*Showrunner · S-Rank* down to *Pilot Viewer*) and saved local Personal Best.
  - **2–4P Pass & Play**: Full-screen color-coded **"Pass the Phone"** privacy shield between turns so nobody peeks while handing over the phone.
- **3 Game Modes**:
  - **Pass & Duel**: 20-second shot clock, speed bonuses, 1.5× / 2× streak multipliers, `50/50 Cut` and `TVMaze Hint` lifelines, and a **Series Finale Final Wager** (`0%` to `ALL IN`).
  - **Sabotage** *(2+ players)*: Secretly pick your opponent's category trap (*Cast*, *Episodes*, *Show Vault*, or *Dealer's Choice*) before handing over the phone.
  - **Couch Mode**: Untimed, relaxed trivia pace.
- **Dynamic Spoiler-Safe Question Engine**: Generates varied questions across Cast, Episode Plots (with automatic answer redaction), Season Sleuth, Fans' Pick (TVMaze ratings), Timeline Clash, Broadcast Vault, and Cross-Show Mashups—with a **TVMaze Dossier** fact card after every answer.
- **iPhone PWA Ready**: Add to Home Screen from Safari for a full-screen standalone experience with Web Audio synthesized sound effects.

## Running Locally

No build step required—serve the folder with any static server:

```bash
python3 -m http.server 8080
```

Then open `http://localhost:8080` in your browser.
