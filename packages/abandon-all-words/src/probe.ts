import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium, type Response } from "playwright";

import {
  parseProbeEvent,
  type NavigationResult,
  type ProbeEvent,
  type ProbeOptions,
} from "./schema.js";

export type CountEntry = readonly [string, number];

export type ProbeSummary = {
  readonly artifacts: {
    readonly networkLog: string;
    readonly screenshot: string;
    readonly summary: string;
  };
  readonly byResourceType: readonly CountEntry[];
  readonly counters: {
    readonly consoleErrors: number;
    readonly failed: number;
    readonly pageErrors: number;
    readonly requests: number;
    readonly responses: number;
  };
  readonly mode: ProbeOptions["mode"];
  readonly navigation: NavigationResult;
  readonly render: {
    readonly bodyTextLength: number;
    readonly rootChildElementCount: number;
    readonly title: string;
  };
  readonly topHosts: readonly CountEntry[];
  readonly url: string;
};

type ProbeEventInput = Omit<ProbeEvent, "t">;

type RenderSnapshot = ProbeSummary["render"];

type SummaryInput = {
  readonly artifacts: ProbeSummary["artifacts"];
  readonly events: readonly ProbeEvent[];
  readonly mode: ProbeOptions["mode"];
  readonly navigation: NavigationResult;
  readonly render: RenderSnapshot;
  readonly url: string;
};

export async function runProbe(options: ProbeOptions): Promise<ProbeSummary> {
  const outDir = resolve(options.out);
  const artifacts = {
    networkLog: resolve(outDir, "network.log"),
    screenshot: resolve(outDir, "screenshot.png"),
    summary: resolve(outDir, "summary.json"),
  } satisfies ProbeSummary["artifacts"];

  mkdirSync(outDir, { recursive: true });
  writeFileSync(artifacts.networkLog, "");

  const browser = await chromium.launch({ headless: !options.headed });

  try {
    const context = await browser.newContext();

    await context.route("**/*", async (route) => {
      const request = route.request();

      logEvent(artifacts.networkLog, {
        kind: "request",
        method: request.method(),
        type: request.resourceType(),
        url: request.url(),
      });

      await (options.mode === "block" ? route.abort() : route.continue());
    });

    const page = await context.newPage();

    page.on("response", (response) => {
      logEvent(artifacts.networkLog, {
        kind: "response",
        status: response.status(),
        url: response.url(),
      });
    });

    page.on("requestfailed", (request) => {
      logEvent(artifacts.networkLog, {
        error: request.failure()?.errorText,
        kind: "failed",
        url: request.url(),
      });
    });

    page.on("console", (message) => {
      logEvent(artifacts.networkLog, {
        kind: "console",
        level: message.type(),
        text: message.text(),
      });
    });

    page.on("pageerror", (error) => {
      logEvent(artifacts.networkLog, {
        kind: "pageerror",
        text: String(error),
      });
    });

    const navigation = await navigate(
      page.goto(options.url, { timeout: options.timeout, waitUntil: "load" }),
    );

    await page.waitForTimeout(options.settle);

    const render = {
      bodyTextLength: await page
        .evaluate(() => document.body?.innerText.length ?? 0)
        .catch(() => 0),
      rootChildElementCount: await page
        .evaluate(() => document.querySelector("#root, #app, main")?.childElementCount ?? -1)
        .catch(() => -1),
      title: await page.title().catch(() => ""),
    } satisfies RenderSnapshot;

    await page.screenshot({ fullPage: true, path: artifacts.screenshot }).catch(() => undefined);

    const summary = summaryFor({
      artifacts,
      events: readEvents(artifacts.networkLog),
      mode: options.mode,
      navigation,
      render,
      url: options.url,
    });

    writeFileSync(artifacts.summary, JSON.stringify(summary, null, 2));

    return summary;
  } finally {
    await browser.close();
  }
}

async function navigate(navigation: Promise<Response | null>): Promise<NavigationResult> {
  return navigation
    .then(
      (response): NavigationResult => ({
        ok: true,
        ...(response === null ? {} : { status: response.status() }),
      }),
    )
    .catch((error: unknown) => ({
      error: messageFor(error),
      ok: false,
    }));
}

function logEvent(path: string, event: ProbeEventInput): void {
  appendFileSync(path, `${JSON.stringify({ t: Date.now(), ...event })}\n`);
}

function readEvents(path: string): readonly ProbeEvent[] {
  return readFileSync(path, "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .flatMap(parseEventLine);
}

function parseEventLine(line: string): readonly ProbeEvent[] {
  try {
    return [parseProbeEvent(JSON.parse(line))];
  } catch {
    return [];
  }
}

function summaryFor(input: SummaryInput): ProbeSummary {
  const requests = input.events.filter((event) => event.kind === "request");

  return {
    artifacts: input.artifacts,
    byResourceType: top(
      countBy(requests, (event) => event.type ?? "(unknown)"),
      20,
    ),
    counters: {
      consoleErrors: input.events.filter(
        (event) => event.kind === "console" && event.level === "error",
      ).length,
      failed: input.events.filter((event) => event.kind === "failed").length,
      pageErrors: input.events.filter((event) => event.kind === "pageerror").length,
      requests: requests.length,
      responses: input.events.filter((event) => event.kind === "response").length,
    },
    mode: input.mode,
    navigation: input.navigation,
    render: input.render,
    topHosts: top(
      countBy(requests, (event) => hostFor(event.url)),
      25,
    ),
    url: input.url,
  };
}

function countBy<T>(
  values: readonly T[],
  keyFor: (value: T) => string,
): Readonly<Record<string, number>> {
  return values.reduce<Readonly<Record<string, number>>>(
    (counts, value) => ({
      ...counts,
      [keyFor(value)]: (counts[keyFor(value)] ?? 0) + 1,
    }),
    {},
  );
}

function top(counts: Readonly<Record<string, number>>, limit: number): readonly CountEntry[] {
  return Object.entries(counts)
    .sort((left, right) => right[1] - left[1] || compareStable(left[0], right[0]))
    .slice(0, limit);
}

function compareStable(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function hostFor(url: string | undefined): string {
  if (url === undefined) {
    return "(missing)";
  }

  try {
    return new URL(url).host;
  } catch {
    return "(invalid)";
  }
}

function messageFor(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
