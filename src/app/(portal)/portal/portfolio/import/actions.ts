"use server";

import { revalidatePath } from "next/cache";

import { requireAgent, requireCapability } from "@/lib/auth/session";
import { recordAudit } from "@/lib/audit/record";
import { rateLimit } from "@/lib/booking/rate-limit";
import { COLUMNS, type ColumnKey } from "@/lib/portfolio/import/columns";
import {
  chosenMappingFrom,
  describeProfileDrift,
  mappingFrom,
  mergeMappings,
  resolveHeaders,
  sameMapping,
  type ResolvedColumn,
} from "@/lib/portfolio/import/mapping";
import { readMapping, writeMapping } from "@/lib/portfolio/import/mapping-store";
import { sourceSlug } from "@/lib/portfolio/import/updates";
import { readProfile } from "@/lib/portfolio/import/profile-store";
import { profileDigest, type ImportProfile } from "@/lib/portfolio/import/profile";
import {
  describeCsvProblem,
  LIMITS,
  parseCsv,
} from "@/lib/portfolio/import/csv";
import { describeXlsxProblem, readWorkbook } from "@/lib/portfolio/import/xlsx";
import {
  describeValueConcerns,
  gridFromSheet,
  sheetChoiceIsObvious,
  summariseConcerns,
  summariseSheets,
  type SheetSummary,
  type WorkbookGrid,
} from "@/lib/portfolio/import/workbook";
import {
  buildImportPlan,
  type ImportPlan,
  type LandlordChoice,
  type Resolution,
} from "@/lib/portfolio/import/plan";
import {
  digestFor,
  envelopeFor,
  openEnvelope,
  sealEnvelope,
} from "@/lib/portfolio/import/envelope";
import {
  lookupExistingByIds,
  lookupExistingByPostcode,
  lookupLandlordsByEmail,
  lookupLinks,
  matchLandlordsByName,
} from "@/lib/portfolio/import/lookup";
import { commitImport, type RowOutcome } from "@/lib/portfolio/import/commit";
import { parseImportRow, type RowValues } from "@/lib/portfolio/import/rows";

/**
 * Uploading, reviewing and confirming a portfolio import.
 *
 * Two actions, and the separation between them is the feature. The first reads
 * a file and **writes nothing**; the second writes what the first showed, and
 * only what the agent then confirmed.
 *
 * Both start with `requireAgent()`, against a verified session, because a
 * server action is a public HTTP endpoint with a generated name. **The
 * organisation comes from that session and from nowhere else** — not from the
 * form, not from the envelope, not from the file. A CSV is the most obviously
 * untrusted input in the product and the one thing it must never be able to
 * say is whose portfolio it is describing.
 */

/**
 * A workbook needs two decisions a CSV does not: which sheet, and which row
 * carries the headings. Neither is taken silently — the action returns the
 * choice, the wizard asks, and the same upload comes back with the answer.
 */
export type SheetChoice = {
  index: number;
  name: string;
  rows: number;
  columns: number;
  sample: string[][];
  headerRow: number;
  headerConfidence: "clear" | "uncertain";
  headerReason: string;
};

export type PreviewState = {
  /** A problem with the file as a whole. */
  error?: string;
  /**
   * Set when the uploaded workbook has more than one sheet with content, or
   * when the heading row is not obvious. The wizard shows the options and
   * posts the same file back with a decision.
   */
  choose?: {
    reason: "sheet" | "header";
    sheets: SheetChoice[];
    /** Which sheet the header question is about, once one is chosen. */
    sheetIndex?: number;
  };
  /** Values the spreadsheet itself has already damaged. Reported, never repaired. */
  valueConcerns?: { row: number; heading: string; message: string }[];
  valueConcernSummary?: string;
  /** The saved settings no longer fit this file's headings. A warning, not a block. */
  profileDrift?: string;
  /** Rows above the chosen headings, so somebody can notice if they were data. */
  skippedRows?: string[][];
  /** Column headers that could not be matched, reported rather than ignored. */
  unknownColumns?: string[];
  /** How every heading in the file was understood, for the mapping panel. */
  resolved?: ResolvedColumn[];
  /** True when BSCJ has configured a profile for this agency. */
  profileConfigured?: boolean;
  /** The profile in force, so the preview can say how the file was read. */
  profile?: ImportProfile;
  /** Keys claimed by two headings — a fault in the file or the mapping. */
  duplicatedColumns?: string[];
  /** Required columns the file does not have at all. */
  missingColumns?: string[];
  /** The export this file was read as (the agency's own label, slugged), and whether its column meanings are already remembered. */
  source?: string;
  mappingRemembered?: boolean;
  /** Properties this source described before that this file did not mention. Reported only. */
  notInFile?: number;
  plan?: ImportPlan;
  /** The signed plan, carried in a hidden field to the confirmation. */
  sealed?: string;
  filename?: string;
};

export type ConfirmState = {
  error?: string;
  done?: {
    status: string;
    created: number;
    updated: number;
    skipped: number;
    failed: number;
    rows: RowOutcome[];
    /** True when this submission was a repeat of one already processed. */
    repeat?: boolean;
  };
};

/**
 * Reads the file and builds the plan. **Writes nothing.**
 *
 * Every limit is enforced before any parsing: the size on the bytes, the row
 * count during the parse, the cell length per cell. A file that exceeds one is
 * refused with a sentence saying which and what to do, never truncated —
 * silently importing the first 500 rows of a 900-row file is the worst
 * available outcome, because it looks like success.
 */
export async function previewImportAction(
  _previous: PreviewState,
  form: FormData,
): Promise<PreviewState> {
  const session = await requireAgent();
  requireCapability(session, "portfolio:write");

  /*
    Rate limited per user rather than per IP: this is an authenticated endpoint
    that reads a file and runs a batch of queries, and one agency behind one
    office IP is the normal case rather than the suspicious one.
  */
  const limited = await rateLimit(`import-preview:${session.user.id}`, 20, 600);
  if (!limited.ok) {
    return { error: "Too many uploads just now. Wait a few minutes and try again." };
  }

  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return { error: "Choose a CSV or Excel (.xlsx) file to upload." };
  }

  /*
    Checked before the bytes are read into memory. A `File` from a form knows
    its size without being consumed, so an oversized upload costs one
    comparison rather than a buffer.
  */
  if (file.size > LIMITS.bytes) {
    return {
      error: describeCsvProblem({ kind: "too_large", bytes: file.size }),
    };
  }

  /*
    The filename is **presentation only**, and is treated as hostile: it is
    never used as a path, never written to disk, and is truncated before it
    goes anywhere near a database column or the screen. A name ending `.xlsx`
    is refused by name, because the honest answer is a one-line instruction
    rather than a parser producing nonsense from zipped XML.
  */
  const filename = file.name.slice(0, 200);

  /*
    **Formats are named, and the ones that are not supported say why.**

    `.xlsx` is read here. `.xls` is the old binary format and is a different
    parser entirely; `.numbers` and `.ods` are different formats again. Each
    is refused with the one-line instruction that fixes it, because a parser
    producing nonsense from a format it does not understand is worse than a
    refusal somebody can act on.
  */
  if (/\.(xls|numbers|ods)$/i.test(filename)) {
    return {
      error:
        "That spreadsheet is not in a format this reads. Open it, choose File → Save As, and pick either Excel Workbook (.xlsx) or CSV — then upload that.",
      filename,
    };
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const isWorkbook = /\.xlsx$/i.test(filename);

  let header: string[];
  let rows: string[][];
  let lineNumbers: number[];
  let valueGrid: WorkbookGrid | null = null;

  if (isWorkbook) {
    const workbook = readWorkbook(bytes);
    if (!workbook.ok) {
      return { error: describeXlsxProblem(workbook.problem), filename };
    }

    const summaries = summariseSheets(workbook.sheets);
    const chosenSheet = chosenIndex(form.get("sheetIndex"), summaries.length);

    /*
      **Never chosen here when there is a choice.** A workbook whose second
      tab is last year's archive is the ordinary case, and a reader that
      picks the first sheet would import it over this year without a word.
    */
    if (chosenSheet === null) {
      if (!sheetChoiceIsObvious(summaries)) {
        return { filename, choose: { reason: "sheet", sheets: toChoices(summaries) } };
      }
    }

    const sheetIndex = chosenSheet ?? 0;
    const sheet = workbook.sheets[sheetIndex];
    if (!sheet) return { error: "That sheet is no longer in the file.", filename };

    const proposal = summaries[sheetIndex].proposal;
    const chosenHeader = chosenIndex(form.get("headerRow"), sheet.rows.length);

    /*
      The heading row is proposed, not decided, and an uncertain proposal is
      shown rather than used. "Best candidate" is a reason to look, not a
      reason to continue.
    */
    if (chosenHeader === null && proposal.confidence === "uncertain") {
      return {
        filename,
        choose: { reason: "header", sheets: toChoices(summaries), sheetIndex },
      };
    }

    const headerRow = chosenHeader ?? proposal.row;
    valueGrid = gridFromSheet(sheet, headerRow);
    header = valueGrid.headers;
    rows = valueGrid.rows;
    /*
      Line numbers are what the preview points at when a row is wrong. For a
      workbook they are the spreadsheet's own row numbers, so "row 14" means
      row 14 when somebody opens the file.
    */
    /* Blank spacing rows are dropped from the grid, so the number is carried, not computed. */
    lineNumbers = valueGrid.sourceRows;
  } else {
    const parsed = parseCsv(bytes);
    if (!parsed.ok) return { error: describeCsvProblem(parsed.problem), filename };
    header = parsed.table.header;
    rows = parsed.table.rows;
    lineNumbers = parsed.table.lineNumbers;
  }

  /*
    Headers are matched to columns once, and anything unmatched is **reported**.
    A column quietly ignored is how a hundred tenant email addresses go missing
    without anybody noticing until the invitations do not arrive.
  */
  /*
    What each heading means, in precedence order: what the agent chose on this
    upload, then this agency's saved mapping, then the template and its
    aliases. The organisation comes from the session — a file cannot name whose
    mapping to load.
  */
  const { profile, configured } = await readProfile(session.organisationId);
  const source = sourceSlug(form.get("source"));
  const remembered = await readMapping(session.organisationId, source);
  const chosen = chosenMappingFrom(form, header) ?? undefined;
  /* The agency's own confirmed mapping for this source lies over BSCJ's profile; what is chosen now lies over both. */
  const saved = mergeMappings(profile.columns, remembered ?? undefined);
  /*
    The agency uploads; it does not decide what its columns mean. BSCJ reviews
    the spreadsheet once and records the reading, so every upload afterwards is
    the same reading — and an agent cannot change, by accident or otherwise,
    what a column is taken to be. The profile is shown in full on the preview.
  */
  const resolution = resolveHeaders({
    headers: header,
    saved,
    chosen,
  });

  const present = new Set(
    Object.keys(resolution.byKey) as ColumnKey[],
  );

  /*
    A combined address satisfies the four separate address columns. An export
    with one address column is the common shape and must not be refused for
    lacking headings it was never going to have — the split is checked per row,
    where a failure names the actual cell.
  */
  if (present.has("fullAddress")) {
    for (const key of ["houseOrName", "street", "postcode"] as ColumnKey[]) {
      present.add(key);
    }
  }

  const profileDrift =
    describeProfileDrift({
      headers: resolution.columns.map((column) => column.header),
      saved,
      unmapped: resolution.unmapped,
    }) ?? undefined;

  const missingColumns = COLUMNS.filter(
    (column) => column.required && !present.has(column.key),
  ).map((column) => column.header);

  const unknownColumns = resolution.unmapped.map((header) =>
    header.slice(0, 60),
  );

  if (missingColumns.length > 0 || resolution.duplicated.length > 0) {
    return {
      error:
        resolution.duplicated.length > 0
          ? "Two columns in that file mean the same thing. Remove one of them from the file, or ask BSCJ to set up your headings so they are read differently."
          : "That file is missing information the import needs. Ask BSCJ to set up how your columns are read (you do not need to change your file), or download the template and use its headings.",
      missingColumns: missingColumns.length ? missingColumns : undefined,
      duplicatedColumns: resolution.duplicated.length
        ? resolution.duplicated.map(
            (key) => COLUMNS.find((column) => column.key === key)?.header ?? key,
          )
        : undefined,
      unknownColumns: unknownColumns.length ? unknownColumns : undefined,
      resolved: resolution.columns,
      profileConfigured: configured,
      profile,
      profileDrift,
      source,
      mappingRemembered: remembered !== null,
      filename,
    };
  }

  const mapping: (ColumnKey | null)[] = resolution.columns.map(
    (column) => column.key,
  );

  const valued = rows.map((values, index) => {
    const record: RowValues = {};
    mapping.forEach((key, column) => {
      if (key) record[key] = values[column];
    });
    return { line: lineNumbers[index] ?? index + 2, values: record };
  });

  if (valued.length === 0) {
    return { error: "That file has headings but no rows.", filename };
  }

  /*
    What the agency already holds, read once for the whole file and **scoped to
    this organisation in the WHERE**. The postcodes come from the file and are
    the subject of the query, never its authority.
  */
  /*
    **From what each row parses to, not from the raw cell.** An export with one combined address column has no postcode
    cell at all, so reading the raw value found nothing held and every repeat upload looked brand new.
  */
  const postcodes = valued.map((row) => {
    const parsed = parseImportRow(row.values, profile);
    return parsed.ok ? parsed.record.property.postcode : (row.values.postcode ?? "");
  });
  const existing = await lookupExistingByPostcode(
    session.organisationId,
    postcodes,
  );
  if (!existing) {
    return { error: "Your portfolio could not be read just now. Try again.", filename };
  }

  const emails = valued.map((row) => row.values.landlordEmail ?? "");
  const landlords = await lookupLandlordsByEmail(session.organisationId, emails);

  /*
    Only when the profile says this agency's names are reliable, and only for
    rows that carry no email — a name match is weaker evidence than an address
    and is never used where an address exists.
  */
  const landlordsByName =
    profile.landlordMatch === "match_existing_by_name"
      ? ((await matchLandlordsByName(
          session.organisationId,
          valued
            .filter((row) => !(row.values.landlordEmail ?? "").trim())
            .map((row) => row.values.landlordName ?? ""),
        )) ?? undefined)
      : undefined;

  /*
    What this source has said before: the agency's own references, and what each property's file values last were. Read
    for this organisation and this source only. If it cannot be read the preview stops: guessing without it would
    treat an old export as new.
  */
  const links = await lookupLinks(session.organisationId, source);
  if (!links) {
    return { error: "Your earlier imports could not be read just now. Try again.", filename };
  }
  const wantedIds = valued
    .map((row) => (row.values.externalRef ?? "").replace(/\s+/g, " ").trim())
    .flatMap((reference) => {
      const link = reference ? links.byRef.get(reference) : undefined;
      return link ? [link.propertyId] : [];
    });
  const existingById = await lookupExistingByIds(session.organisationId, wantedIds);
  if (!existingById) {
    return { error: "Your portfolio could not be read just now. Try again.", filename };
  }

  const plan = buildImportPlan({
    rows: valued,
    existing,
    existingLandlordEmails: new Set(landlords ? [...landlords.keys()] : []),
    landlordsByName,
    profile,
    links,
    existingById,
  });

  const mentioned = new Set(plan.rows.flatMap((row) => (row.existingPropertyId ? [row.existingPropertyId] : [])));
  const notInFile = [...links.byProperty.keys()].filter((id) => !mentioned.has(id)).length;

  const envelope = envelopeFor({
    organisationId: session.organisationId,
    filename,
    rows: plan.rows,
    /*
      The reading this plan was computed under. Compared at confirmation, so a
      profile BSCJ corrects in between invalidates the preview rather than
      silently writing under a reading nobody holds any more.
    */
    profileDigest: profileDigest(profile),
    source,
    mapping: mappingFrom(resolution),
    notInFile,
  });

  await recordAudit({
    actorUserId: session.user.id,
    kind: "portfolio.import.previewed",
    subjectType: "agent_organisation",
    subjectId: session.organisationId,
    // Counts, never contents. No address, no landlord, no tenant.
    detail: { rows: plan.rows.length, counts: plan.counts, source },
  });

  /*
    What the spreadsheet had already lost before anybody uploaded it. Reported
    on the preview beside the rows it affects, and never repaired: a leading
    zero added here would be a telephone number this code invented.
  */
  const concerns = valueGrid
    ? describeValueConcerns(valueGrid, resolution.byKey)
    : [];

  return {
    plan,
    sealed: sealEnvelope(envelope),
    source,
    mappingRemembered: remembered !== null,
    notInFile,
    filename,
    unknownColumns: unknownColumns.length ? unknownColumns : undefined,
    resolved: resolution.columns,
    profileConfigured: configured,
    profile,
    valueConcerns: concerns.length
      ? concerns.slice(0, 20).map((concern) => ({
          row: concern.row,
          heading: concern.heading,
          message: concern.message,
        }))
      : undefined,
    valueConcernSummary: summariseConcerns(concerns) ?? undefined,
    profileDrift,
    skippedRows: valueGrid && valueGrid.skipped.length ? valueGrid.skipped : undefined,
  };
}

/**
 * A choice the browser sent back, as an index this can trust.
 *
 * Anything that is not a whole number inside the range is treated as "not
 * chosen", which sends the question back rather than guessing — the same
 * rule the rest of this file follows for every value a form supplies.
 */
function chosenIndex(value: FormDataEntryValue | null, length: number): number | null {
  if (typeof value !== "string" || value.trim() === "") return null;
  const index = Number(value);
  if (!Number.isInteger(index) || index < 0 || index >= length) return null;
  return index;
}

/** The sheet summaries, flattened for the wizard. */
function toChoices(summaries: SheetSummary[]) {
  return summaries.map((summary) => ({
    index: summary.index,
    name: summary.name,
    rows: summary.rows,
    columns: summary.columns,
    sample: summary.sample,
    headerRow: summary.proposal.row,
    headerConfidence: summary.proposal.confidence,
    headerReason: summary.proposal.reason,
  }));
}


/**
 * Writes the reviewed plan.
 *
 * Everything written comes out of the **signed envelope** — what the agent saw
 * — rather than from any field the browser could have edited. The only thing
 * taken from the submission is the per-row resolution, and an absent one is
 * read as `skip`: a lost checkbox must never become permission to overwrite a
 * tenant.
 */
export async function confirmImportAction(
  _previous: ConfirmState,
  form: FormData,
): Promise<ConfirmState> {
  const session = await requireAgent();
  requireCapability(session, "portfolio:write");

  const sealed = typeof form.get("plan") === "string"
    ? String(form.get("plan"))
    : undefined;

  /*
    The profile as it is **now**. `openEnvelope` refuses a plan computed under
    a different one, so a correction BSCJ makes between preview and confirm
    invalidates the review instead of writing under a superseded reading.
  */
  const { profile } = await readProfile(session.organisationId);

  const envelope = openEnvelope(
    sealed,
    session.organisationId,
    new Date(),
    profileDigest(profile),
  );
  if (!envelope) {
    return {
      error:
        "That review is no longer valid. It may have expired, or the import settings for your agency may have changed. Upload the file again and check the preview.",
    };
  }

  /*
    Resolutions, read as an allow-list. Anything that is not exactly "update"
    is `skip`, so a malformed, missing or unexpected value fails towards
    changing nothing.
  */
  const resolutions = new Map<number, Resolution>();
  /*
    Who the agent said each contactless landlord is, read the same way: an
    allow-list of two answers, and anything else — missing, malformed, a radio
    nobody touched — is `unanswered`, which **holds** the row. A lost control
    must never become permission to attach a property, and the invoices that
    follow it, to somebody who merely shares a name.

    Note what is *not* read here: no landlord id. The only id in play is the
    one inside the signed envelope, so the browser can accept or decline the
    suggestion the preview made and cannot name a different landlord.
    `createProperty` then re-checks that the landlord belongs to this agency.
  */
  const identities = new Map<number, LandlordChoice>();
  for (const write of envelope.writes) {
    const chosen = form.get(`resolution-${write.line}`);
    resolutions.set(write.line, chosen === "update" ? "update" : "skip");

    const identity = form.get(`landlord-${write.line}`);
    identities.set(
      write.line,
      identity === "existing" ? "existing" : identity === "new" ? "new" : "unanswered",
    );
  }

  const digest = digestFor(envelope, resolutions, identities);

  const result = await commitImport({
    organisationId: session.organisationId,
    actorUserId: session.user.id,
    envelope,
    planDigest: digest,
    resolutions,
    identities,
  });

  if (result.status === "not_configured") {
    return { error: "The database is not configured." };
  }
  if (result.status === "failed_to_claim") {
    return { error: "That import could not be started. Try again." };
  }

  if (result.status === "already_submitted") {
    /*
      The retry-safe path, and it reports rather than refuses. A refresh, a
      double-click or a second tab arrives here; the agent is shown what the
      first submission actually did instead of a warning that tells them
      nothing about whether their properties are in.
    */
    revalidatePath("/portal/portfolio");
    return {
      done: {
        status: result.previous?.status ?? "done",
        created: result.previous?.created ?? 0,
        updated: result.previous?.updated ?? 0,
        skipped: result.previous?.skipped ?? 0,
        failed: result.previous?.failed ?? 0,
        rows: result.previous?.rows ?? [],
        repeat: true,
      },
    };
  }

  /*
    What the agency confirmed is remembered for this source, so the next upload of the same export needs no mapping. Only
    after a confirmation that wrote something, and only when it differs from what was already remembered.
  */
  if (result.created + result.updated > 0 || result.skipped > 0) {
    const previous = await readMapping(session.organisationId, envelope.source ?? "default");
    if (!previous || !sameMapping(previous, envelope.mapping ?? {})) {
      await writeMapping({
        organisationId: session.organisationId,
        source: envelope.source ?? "default",
        columns: envelope.mapping ?? {},
        actorUserId: session.user.id,
      });
    }
  }

  await recordAudit({
    actorUserId: session.user.id,
    kind: "portfolio.import.confirmed",
    subjectType: "agent_organisation",
    subjectId: session.organisationId,
    detail: {
      importId: result.importId,
      status: result.status,
      created: result.created,
      updated: result.updated,
      skipped: result.skipped,
      failed: result.failed,
    },
  });

  revalidatePath("/portal/portfolio");

  return {
    done: {
      status: result.status,
      created: result.created,
      updated: result.updated,
      skipped: result.skipped,
      failed: result.failed,
      rows: result.rows,
    },
  };
}
