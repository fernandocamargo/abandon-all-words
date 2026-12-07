#!/usr/bin/env node
import { readFileSync } from "node:fs";

const input = readFileSync(0, "utf8").trim();

if (input === "The dog barked.") {
  process.stderr.write("NOTE: 1 readings, added 10 / 2 edges to chart\n");
  process.stdout.write(`SENT: ${input}
[ LTOP: h0
INDEX: e2 [ e SF: prop TENSE: past MOOD: indicative ]
RELS: < [ _the_q<0:3> LBL: h4 ARG0: x3 RSTR: h5 BODY: h6 ]
 [ _dog_n_1<4:7> LBL: h7 ARG0: x3 ]
 [ _bark_v_1<8:15> LBL: h1 ARG0: e2 ARG1: x3 ] >
HCONS: < h0 qeq h1 h5 qeq h7 >
ICONS: < > ]
`);
  process.exit(0);
}

process.stderr.write("NOTE: 0 readings, added 1 / 0 edges to chart\n");
process.exit(0);
