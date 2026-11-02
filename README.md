[README.md](https://github.com/user-attachments/files/34288410/README.md)
# Gift Drop Gorilla — Demo Arcade

## Deploy to Render
- Root directory: leave blank if `package.json` is in repository root.
- Build command: `npm install`
- Start command: `npm start`
- Optional environment variables: `BOT_TOKEN`, `PUBLIC_URL`

## Features
- Separate Home, Cases, Games, Gifts, Inventory, Leaders and Earn pages
- 10 demo cases and collectible demo items
- Aviator, Upgrade, Ladder and Gift Arena demo mechanics
- Referral/task UI and demo leaderboard
- localStorage saves demo balance and inventory on the current browser

## Important limitations
This is a front-end demo. TON-labelled balance is virtual demo currency only, not real TON and not redeemable for money.
Deposits, withdrawals, Telegram Stars, cards, NFT/gift transfers and real referral verification are not implemented.
The leaderboard is demo/local and is not shared across users. A shared leaderboard requires a backend database and authenticated Telegram user IDs.
Before any real-money/crypto functionality, obtain legal review and implement secure server-side balances, payments, anti-fraud controls, age and jurisdiction checks.
