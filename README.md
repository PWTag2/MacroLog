# MacroLog

A food log that counts calories and macros. Search for a food, enter an amount in any unit, say whether you weighed it raw or cooked, and it's added to that day's log. Each day starts blank, and you add numbered meals and snacks as you eat. Set daily or weekly targets and look back over any day, week, month or year.

## Run it

You need [Node.js](https://nodejs.org) 22 or newer.

```sh
npm install
npm start
```

Open http://localhost:3000 and create your account. Sign-ups close after the first account, so nobody else can register. Your log is saved in `macrolog.db` in this folder. Copy that file to back it up.

### Packaged foods

Basic foods are built in. Packaged foods are looked up in USDA FoodData Central, which needs a free key:

1. Get one at https://fdc.nal.usda.gov/api-key-signup
2. Copy `.env.example` to `.env` and paste the key after `FDC_API_KEY=`
3. Restart MacroLog

Without a key, MacroLog uses USDA's shared demo key, which only allows a few searches.

### Forgotten password

```sh
npm run reset-password -- <username> <new password>
```

## How it counts

- **Raw and cooked** versions of a food have separate numbers, because cooking changes how much water is in it. When both exist you have to pick one.
- **Cups and ml** use each food's own weight per cup. When there's no data for that, only weights are offered.
- **Recipes** use the raw ingredients and the finished dish's weight, so a cooked portion comes out right.
- **Past days don't change** when you edit a food or recipe later.
- **On target** means every target in the goal was met, within the goal's tolerance. Today, and days with nothing logged, aren't counted.
- **Weeks** run Sunday to Saturday.

## Develop

```sh
npm run dev        # the app with live reload, at http://localhost:5173
npm test
npm run typecheck
```

- `shared/`: units, nutrients, goals and dates, used by both sides
- `server/`: the API (Hono) and database (SQLite through libSQL)
- `web/`: the pages (React)
- `scripts/`: builds the food data and resets passwords

### Update the built-in foods

Download the JSON files for SR Legacy, Foundation Foods and FNDDS from https://fdc.nal.usda.gov/download-datasets, unzip them, then list them in this order:

```sh
npm run foods -- sr_legacy.json foundation.json survey.json
```

Food data: U.S. Department of Agriculture, Agricultural Research Service. FoodData Central. Public domain (CC0).
