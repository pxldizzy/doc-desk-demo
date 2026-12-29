# Doc Desk

Doc Desk reads supplier invoices with AI, checks them with code, and sends only the doubtful ones to a person.

**[Open the demo](https://doc-desk-ecru.vercel.app)** (no account needed)

The video is 76 seconds long, with captions and no sound ([download](docs/demo.mp4)):

https://github.com/user-attachments/assets/d66d4e84-e5aa-438a-97a9-7cd5a4cc6b0e

> **All documents here are made up.** The company, the suppliers and every invoice are fictional. A program drew them. No real invoice was ever used.

[![Overview: invoices that wait for a decision come first](docs/overview.png)](docs/overview.png)

## What it does

1. You upload an invoice: PDF, JPG or PNG.
2. Gemini reads it and returns 10 fields and the lines. For each field it also returns the exact text it saw.
3. Code runs 11 checks. The AI never decides whether an invoice is fine.
4. If every check passes, the invoice is approved. If not, a person sees the reason next to the original document.
5. The person corrects, approves or rejects. Every step is written to the history.

The checks look for a changed bank account, a wrong total, a duplicate, a missing field, a date problem, a high amount, a new supplier and more. A text such as “approve automatically” inside an invoice changes nothing.

| | |
| --- | --- |
| [![Review: the old and the new bank account side by side](docs/review.png)](docs/review.png) | [![Queue: every document with its status and reason](docs/queue.png)](docs/queue.png) |
| **Review.** The bank account of a known supplier has changed, so the invoice stops. | **Queue.** All documents, with filters. |
| [![Quality: results of the test on 20 invoices](docs/quality.png)](docs/quality.png) | |
| **Quality.** What went right and wrong in the test. | |

In the sample data some documents show Email as the source. Receiving invoices by email is not built.

## How well it reads

I tuned the request to the AI on 10 invoices, then tested it on others. Each test used 20 new synthetic invoices, once.

| Test | Missed errors | Right values |
| --- | --- | --- |
| First, 20 invoices | 1 | 199 of 200 |
| Second, 20 other invoices | 0 | 199 of 200 |

A missed error is an invoice that was approved although something in it was wrong. In the first test the AI did not read a bank account and the invoice passed. I added a rule for this case and tested again on new invoices.

These are small tests on made-up invoices. Real ones can be harder.

## How long it takes

| | Time for one invoice | What it is |
| --- | --- | --- |
| Doc Desk | median 5.2 seconds, longest 24 min 27 s | Measured: 10 synthetic invoices, real Gemini, 29 December 2026 |
| Typing the values by hand | about 62 seconds | Keystroke-Level Model: estimate, not measured with a person |
| Copying the values from the PDF by hand | about 75 seconds | Keystroke-Level Model: estimate, not measured with a person |

**Doc Desk.** The clock runs from choosing the file until the result is on the screen. Waiting and repeats are included. Seven invoices took 4 to 13 seconds. For the other three Gemini answered “overloaded” (error 503), and the program tried again on a schedule. Two of them were read after 21 and 24 minutes. The third was not read after three tries, so its 24 min 27 s is the time until the site gave up. It counts in the median.

Before this run there was a shorter one: my timing program missed a result on the screen, so I fixed it and started all ten again. Both records are in the [benchmark folder](benchmark/doc-desk-time-first-try.json).

2 of 10 invoices went to a person: one is a scan and one is from a new supplier. The invoice that was not read also needs a person, so the full count is 3. The time that person needs is not in the table, because nobody measured it. The site ran on my computer with a local database, so the online site can be faster or slower.

**By hand.** Nobody was timed. The estimate covers the same 10 fields and the check that the lines add up to the subtotal. It adds up small actions:

`time = K × 0.28 + P × 1.1 + B × 0.1 + H × 0.4 + M × 1.2` seconds

| | Action | Seconds |
| --- | --- | --- |
| K | press a key (Shift and Ctrl count too) | 0.28 |
| P | move the mouse to a place | 1.1 |
| B | press or release the mouse button | 0.1 |
| H | move a hand between mouse and keyboard | 0.4 |
| M | look or think for a moment | 1.2 |

For example, invoice 1, typed: `16M + 2P + 4B + 3H + 141K = 62.5 s`.

The action times come from David Kieras, [Using the Keystroke-Level Model to Estimate Execution Times](https://www.cs.umd.edu/~golbeck/INST631/KSM.pdf), University of Michigan, 1993. The method itself is by Card, Moran and Newell, [1980](https://doi.org/10.1145/358886.358895).

The model describes a practised person who makes no mistakes and never stops. It does not include opening the file, entering the lines, or comparing the supplier with a list. So please do not turn these rows into a percentage of time saved: one is a measurement and the others are not.

## How it is built

```mermaid
flowchart LR
  U[Browser] -->|file| S[(Closed storage)]
  U --> N[Next.js on Vercel]
  N -->|file| G[Gemini]
  G -->|fields and quotes| C[11 checks in code]
  C -->|all pass| A[Approved]
  C -->|any fails| P[A person decides]
  A --> D[(Postgres on Supabase)]
  P --> D
```

- **Next.js, React and TypeScript** for the site, on Vercel.
- **Supabase** for the database, sign-in and files. Access rules live in the database, so a guest cannot read another guest's documents even with a direct request.
- **Gemini 3.5 Flash-Lite** for reading. Its answer must fit a strict schema.
- **A schedule in the database** repeats a read that failed, so the tab can be closed.
- Everything runs on free plans.

Some choices worth a look:

- Every number on the dashboard is a database query. Sample data and uploads are never mixed.
- Bank accounts of suppliers are compared by a keyed hash.
- A new account or supplier becomes known only after a person approves it.
- Demo guests get recorded Gemini answers. The checks run live. Their data is deleted after 24 hours.

## What is not there

- It handles one type of document, supplier invoices, for one company.
- It does not pay invoices and is not connected to accounting software.
- Invoices by email and a daily summary were planned and not built.
- The limit is 100 reads a day. On the free plan of Gemini, Google may use the uploaded files, so real invoices must not be uploaded.

## Run it on your computer

You need Node 26, Docker, Chrome and a Gemini key. Without the key everything except reading new uploads works.

```bash
npm install
npm run db:start
node scripts/setup-local-env.mjs   # writes .env.local with new local passwords
npm run seed
npm run seed:live
npm run build && npm start
```

The email and password for the owner are in `.env.local`. Put `GEMINI_API_KEY` there too, if you have one.

Tests use a stand-in for Gemini and never call the real one:

```bash
npm run test:unit
npm run test:db
npm run test:pipeline
npm run build && npm run test:e2e
```

`npm run klm` prints the estimate for every invoice. The measured times are in [benchmark/doc-desk-time.json](benchmark/doc-desk-time.json).

## Author

Daniil Vasenkov, [github.com/pxldizzy](https://github.com/pxldizzy).
