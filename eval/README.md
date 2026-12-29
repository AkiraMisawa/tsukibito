# Checking the judgment of a real model

`npm test` uses a fake model that does what it is told. It proves that the app works, but not that a
real model picks the right expert or writes down something useful. These checks do, for the lines
under *Judgment* in [SPEC.md](../SPEC.md).

```sh
npm run eval
npm run eval -- -t "expert in charge"   # only the tests whose name contains this
EVAL_MODEL=azure/gpt-5 npm run eval     # another model
npm run eval -- -t "an expert that"     # what experts write down
```

It uses the models and the login of the app on this computer, and starts with the model that a new
conversation would use. Experts and history come from `data/` and a temporary folder, so your own
are neither read nor changed. The company, the files, and the password in `data/` are made up.

**It spends tokens.** With the model `auto` of GitHub Copilot, three runs on 2026-12-28 took 3 to 6
minutes and 0.66, 0.77 and 2.48 credits: `auto` sometimes chooses an expensive model. With a model of
your choice, you know better what to expect. The last line of the output says how many it was, and
the one before it how long the user waited after each message. Run it when they buy something:

- after changing the instructions or the tools, in `server/instructions.ts` and `server/tools.ts`
- before switching to another model, to see whether a cheaper one is good enough

To keep the cost down, the experts give fixed answers while tsukibito is being checked, one
conversation serves several checks, and the results are judged by plain code instead of another
model. A real model does not always answer the same way: when a check fails, run it again on its own
before changing anything. The temporary folder is kept after a failure, and shows what the experts
read and wrote.
