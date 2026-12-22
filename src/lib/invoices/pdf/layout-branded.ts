/**
 * The branded invoice, layout 2.
 *
 * The design is BSCJ's approved final blank master ("BSCJ Solutions LTD - FINAL Blank Template", from the standalone
 * Invoice Generator): the deep-navy masthead with the orange edge and "INVOICE" tab, the light service band, bordered
 * customer and invoice-detail cards with navy headers, the orange-ruled table, the solid navy total bar and the
 * navy "Details for Payment" panel with an orange header. Colours and the A4 page are the master's.
 *
 * What is deliberately different from the master, and why:
 *
 * - **Nothing about the business is in this file.** Name, tagline, telephone, email, service lines, legal footer and
 *   payment instructions arrive in `identity`, `terms` and `vat`, which are `business_setting` and are frozen onto
 *   each invoice at issue. The master hard-codes a name, a telephone number and a personal bank account.
 * - **Unconfirmed claims are not printed.** The master carries "8+ years' experience", "Qualified gas engineer" and a
 *   "free CP12 reminder" panel. None is configured here, so none is drawn.
 * - **Quantity and unit price are columns**, because an invoice raised from a job may carry more than one line.
 * - **The service address has its own labelled strip**, apart from the customer's billing address.
 * - **It paginates.** Rows that do not fit continue on a further page with a compact masthead and a repeated table
 *   heading; the total and the payment panel stay together on the last page. The master is one page.
 * - **Heading face.** The master sets headings in DIN Alternate Bold, an Apple font that is not redistributed here;
 *   headings are Carlito Bold, the embedded face the rest of the invoice already uses.
 *
 * Pure: data and a painter in, warnings out. A warning means something would not fit; the invoice is not issued
 * while any warning stands.
 */

import { poundsFromPence, type InvoiceRenderInput } from "./layout";
import { fitOrOverflow, textWidth, unprintable, wrapText, type Painter } from "./painter";

const NAVY = "#0b1b30";
const ORANGE = "#e2680f";
const DEEP_ORANGE = "#ad4300";
const LIGHT = "#f2f6fb";
const BORDER = "#c2d5ec";
const PAPER = "#f5f7fa";
const SLATE = "#1c3a63";
const WARM = "#fff3e8";
const WHITE = "#ffffff";

const PAGE = { w: 595.5, h: 842 };
const X0 = 44;
const W = 505.38;
const X1 = X0 + W;

// Table columns: description | qty | unit price | amount.
const COL = { descX: 54, descW: 262, qtyCx: 346, unitR: 446, amountR: 541 };

const FLOOR = 74; // nothing but the footer is drawn below this
const ROW_PAD = 8;
const LEAD = 12.5;

type Row = { lines: string[]; qty: string; unit: string; amount: string; h: number };

function hline(p: Painter, x: number, y: number, w: number, color: string, t = 0.7): void {
  p.color(color);
  p.rect(x, y, w, t);
}

function border(p: Painter, x: number, y: number, w: number, h: number, color = BORDER): void {
  p.color(color);
  p.rect(x, y, w, 0.7);
  p.rect(x, y + h, w, 0.7);
  p.rect(x, y, 0.7, h);
  p.rect(x + w, y, 0.7, h);
}

export function paintInvoiceBranded(input: InvoiceRenderInput, p: Painter): string[] {
  const { data, identity, terms, vat } = input;
  const warn: string[] = [];

  // Anything the font cannot print would come out as "?": say where, rather than print it wrong.
  const checked: [string, string | null | undefined][] = [
    ["payer's name", data.payerName],
    ["billing address", data.billingAddressLines.join(" ")],
    ["service address", data.propertyLine],
    ...data.lines.map((line, i): [string, string] => [`item ${i + 1}`, line.description]),
    ["business details", [identity.displayName, identity.legalName, identity.footerText, ...identity.addressLines].join(" ")],
    ["payment details", [terms.paymentTerms, terms.paymentInstructions].join(" ")],
  ];
  for (const [where, value] of checked) {
    const bad = unprintable(value ?? "");
    if (bad.length > 0) warn.push(`The ${where} contains characters the invoice cannot print (${bad.join(" ")}). Change them.`);
  }

  // -- Measure everything first, so the page count is known before page one is drawn ------------------------------
  const rows: Row[] = data.lines.map((line) => {
    const out: string[] = [];
    for (const para of line.description.replace(/\r/g, "").split("\n")) {
      if (!para.trim()) out.push("");
      else out.push(...wrapText("reg", para.trim(), 10.5, COL.descW));
    }
    while (out.length > 1 && out[out.length - 1] === "") out.pop();
    if (out.length === 0) out.push("");
    return {
      lines: out,
      qty: String(line.quantity),
      unit: poundsFromPence(line.unitPricePence),
      amount: poundsFromPence(line.totalPence),
      h: out.length * LEAD + ROW_PAD * 2,
    };
  });

  // The service band holds only what is configured: up to two services lines, then the qualifications line.
  const bandRows = [
    ...identity.serviceLines.slice(0, 2).map((text, i) => ({ text, size: i === 0 ? 13 : 11, label: `services line ${i + 1}` })),
    ...(identity.qualifications ? [{ text: identity.qualifications, size: 10, label: "qualifications line" }] : []),
  ];
  const hasBand = bandRows.length > 0;
  const tagline = identity.tagline ?? (identity.tradingName ? `Trading as ${identity.tradingName}` : null);

  // Payment lines: as configured, one per line.
  const payLines = (terms.paymentInstructions ?? "")
    .replace(/\r/g, "")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  const PAY_MAX = 5;
  if (payLines.length > PAY_MAX) {
    warn.push(
      `Payment details are ${payLines.length} lines and only ${PAY_MAX} fit. Not printed: ${payLines.slice(PAY_MAX).join(" / ")}.`,
    );
  }
  const payShown = payLines.slice(0, PAY_MAX);
  const termsLines = terms.paymentTerms ? wrapText("ital", terms.paymentTerms, 9.5, 480).slice(0, 3) : [];
  if (terms.paymentTerms && wrapText("ital", terms.paymentTerms, 9.5, 480).length > 3) {
    warn.push("The payment terms need more than three lines. Shorten them.");
  }

  const vatOn = Boolean(vat.registered && vat.number);
  const totalsH = (vatOn ? 44 : 0) + 40; // optional subtotal and VAT rows, then the total bar
  const termsH = termsLines.length > 0 ? termsLines.length * 11 + 12 : 0;
  const payH = payShown.length > 0 ? 34 + payShown.length * 17 + 12 : 0;
  const tailH = totalsH + 14 + termsH + payH;

  // Legal footer text, drawn on every page.
  const registered = [...identity.addressLines, ...(identity.postcode ? [identity.postcode] : [])].join(", ");
  const legalBits = [
    identity.legalName,
    identity.companyNumber ? `Company number ${identity.companyNumber}` : null,
    registered ? `Registered office: ${registered}` : null,
  ].filter((v): v is string => Boolean(v));
  const legalLines = legalBits.length > 0 ? wrapText("reg", legalBits.join("  ·  "), 8, 505) : [];
  const footerLines = [
    ...(identity.footerText ? wrapText("reg", identity.footerText, 8, 505) : []),
    ...(vatOn ? [`VAT registration number: ${vat.number}`] : []),
  ];
  const allFooter = [...legalLines, ...footerLines].slice(0, 4);

  // -- Page one's fixed top section ---------------------------------------------------------------------------------
  const bandTop = 729;
  const bandBottom = bandTop - (32 + Math.max(0, bandRows.length - 1) * 14);
  const cardTop = hasBand ? bandBottom - 20 : 720;

  /*
    Billing text is wrapped, never shrunk: a long name is a few readable lines, not one tiny one. The customer card
    grows with it (the invoice-detail card beside it stretches to match), up to eight lines in all.
  */
  const nameAll = wrapText("bold", data.payerName || "", 11.5, 266);
  const nameLines = nameAll.slice(0, 3);
  if (nameAll.length > 3) {
    warn.push("The payer's name is longer than three lines. Shorten it, or use the company name on its own.");
  }
  const addrAll: string[] = [];
  for (const raw of data.billingAddressLines.length > 0 ? data.billingAddressLines : []) {
    addrAll.push(...wrapText("reg", raw, 10.5, 266));
  }
  const addrRoom = Math.max(0, 8 - nameLines.length);
  if (addrAll.length > addrRoom) {
    warn.push(
      `The billing address is ${addrAll.length} lines and only ${addrRoom} fit in the customer card. Not printed: ${addrAll
        .slice(addrRoom)
        .join(" / ")}. Shorten it.`,
    );
  }
  const textLines = nameLines.length + Math.min(addrAll.length, addrRoom);
  const CARD_H = Math.max(104, 24 + 14 + textLines * 13 + 8);
  const cardBottom = cardTop - CARD_H;

  // The strip under the cards: the service address, or on a monthly invoice the period it covers.
  const stripLabel = data.billingPeriod ? "BILLING PERIOD" : "SERVICE ADDRESS";
  const stripText = data.billingPeriod ?? data.propertyLine;
  const svcLines = stripText ? wrapText("bold", stripText, 11, 360) : [];
  if (svcLines.length > 4) {
    warn.push("The service address is longer than four lines. Correct or shorten it on the job.");
  }
  const svcShown = svcLines.slice(0, 4);
  const stripH = svcShown.length === 0 ? 0 : 14 + svcShown.length * 13;
  const stripTop = cardBottom - 8;
  const stripBottom = stripTop - stripH;
  const headTop = (stripH > 0 ? stripBottom : cardBottom) - 12;
  const HEAD_H = 26;

  // -- Pagination ---------------------------------------------------------------------------------------------------
  type Page = { rows: Row[]; top: number };
  const pages: Page[] = [{ rows: [], top: headTop - HEAD_H }];
  let cursor = headTop - HEAD_H;
  for (const row of rows) {
    if (cursor - row.h < FLOOR && pages[pages.length - 1]!.rows.length > 0) {
      const contTop = 770 - HEAD_H;
      pages.push({ rows: [], top: contTop });
      cursor = contTop;
    }
    if (cursor - row.h < FLOOR) {
      warn.push("A single line is too tall for a page. Shorten its description.");
    }
    pages[pages.length - 1]!.rows.push(row);
    cursor -= row.h;
  }
  // Keep the total with at least one line: if the tail does not fit below the last row, carry that row over.
  if (cursor - tailH < FLOOR) {
    const last = pages[pages.length - 1]!;
    if (last.rows.length > 1) {
      const carried = last.rows.pop()!;
      const contTop = 770 - HEAD_H;
      pages.push({ rows: [carried], top: contTop });
      cursor = contTop - carried.h;
    } else {
      const contTop = 770 - HEAD_H;
      pages.push({ rows: [], top: contTop });
      cursor = contTop;
    }
  }
  if (cursor - tailH < FLOOR) warn.push("The total and payment details do not fit on a page.");
  const pageCount = pages.length;

  // -- Drawing helpers ----------------------------------------------------------------------------------------------
  const status = data.draft ? "DRAFT" : data.voided ? "VOID" : null;
  const big = (word: string, y: number) => {
    p.color("#f7dccb");
    p.text("display", 54, PAGE.w / 2 - textWidth("display", word, 54) / 2, y, word);
  };
  /** Solid banners in the page margins: always visible, on every page, covering nothing. */
  const banners = () => {
    const words = [
      status === "DRAFT" ? "DRAFT: NOT AN INVOICE" : status === "VOID" ? "VOID: DO NOT PAY" : null,
      data.demonstration ? "DEMONSTRATION: FICTIONAL, DO NOT PAY" : null,
    ].filter((w): w is string => w !== null);
    if (words.length === 0) return;
    const line = words.join("  |  ");
    for (const y of [826, 14]) {
      p.color(DEEP_ORANGE);
      p.rect(28, y, 539.5, 14);
      p.color(WHITE);
      p.textCentre("display", 9, PAGE.w / 2, y + 4, line);
    }
  };
  const background = () => {
    p.color(PAPER);
    p.rect(0, 0, PAGE.w, PAGE.h);
    p.color(WHITE);
    p.rect(28, 40, 539.5, 784);
    // A large faint mark **under** the content, so it can never make a charge unreadable.
    if (status) big(status, 400);
    if (data.demonstration) big("DEMONSTRATION", 190);
  };

  const footer = (n: number) => {
    banners();
    hline(p, X0, 66, W, BORDER, 0.5);
    p.color(SLATE);
    allFooter.forEach((ln, i) => p.textCentre("reg", 8, PAGE.w / 2, 56 - i * 9.5, ln));
    if (pageCount > 1) {
      p.color(NAVY);
      p.textRight("bold", 8.5, X1, 45, `Page ${n} of ${pageCount}`);
    }
  };

  const tableHeading = (top: number) => {
    // `top` is the top edge of the heading row.
    p.color(LIGHT);
    p.rect(X0, top - HEAD_H, W, HEAD_H);
    p.color(ORANGE);
    p.rect(X0, top - 1, W, 2);
    p.color(NAVY);
    p.text("display", 11, COL.descX, top - 17, "Description");
    p.textCentre("display", 11, COL.qtyCx, top - 17, "Qty");
    p.textRight("display", 11, COL.unitR, top - 17, "Unit price");
    p.textRight("display", 11, COL.amountR, top - 17, "Amount");
    hline(p, X0, top - HEAD_H, W, BORDER, 0.5);
  };

  const drawRows = (list: Row[], startY: number) => {
    let y = startY;
    for (const row of list) {
      p.color(NAVY);
      row.lines.forEach((ln, i) => {
        if (ln) p.text("reg", 10.5, COL.descX, y - ROW_PAD - 9 - i * LEAD, ln);
      });
      const base = y - ROW_PAD - 9;
      p.textCentre("reg", 10.5, COL.qtyCx, base, row.qty);
      p.textRight("reg", 10.5, COL.unitR, base, row.unit);
      p.textRight("bold", 10.5, COL.amountR, base, row.amount);
      y -= row.h;
      hline(p, X0, y, W, BORDER, 0.5);
    }
    return y;
  };

  // -- Page one -----------------------------------------------------------------------------------------------------
  background();

  // Masthead
  p.color(NAVY);
  p.rect(28, 737, 539.5, 87);
  p.color(ORANGE);
  p.rect(28, 737, 5, 87);
  p.rect(470, 793, 79, 20);
  p.color(NAVY);
  p.textCentre("display", 11, 509.5, 799, "INVOICE");

  p.color(WHITE);
  if (identity.displayName) {
    const fit = fitOrOverflow("display", identity.displayName, 34, 415, 18);
    if (fit.overflows) warn.push("The trading name is too long for the masthead. Shorten it.");
    p.text("display", fit.size, X0, 771, identity.displayName);
  }
  if (tagline) {
    const fit = fitOrOverflow("bold", tagline, 12, 300, 8);
    if (fit.overflows) warn.push("The tagline is too long for the masthead. Shorten it.");
    p.text("bold", fit.size, X0, 752, tagline);
  }
  if (identity.phone) {
    const text = `Telephone: ${identity.phone}`;
    const fit = fitOrOverflow("bold", text, 11.5, 190, 8);
    if (fit.overflows) warn.push("The telephone line is too long for the masthead. Shorten it.");
    p.textRight("bold", fit.size, 549, 757, text);
  }
  if (identity.email) {
    p.color(BORDER);
    const fit = fitOrOverflow("bold", identity.email, 10.5, 230, 8);
    if (fit.overflows) warn.push("The email address is too long for the masthead. Shorten it.");
    p.textRight("bold", fit.size, 549, 744, identity.email);
  }

  // Service band (optional: only what is configured)
  if (hasBand) {
    p.color(LIGHT);
    p.rect(X0, bandBottom, W, bandTop - bandBottom);
    border(p, X0, bandBottom, W, bandTop - bandBottom);
    p.color(ORANGE);
    p.rect(X0, bandBottom - 4, W, 5);
    p.color(NAVY);
    bandRows.forEach((row, i) => {
      const fit = fitOrOverflow("bold", row.text, row.size, 480, 8);
      if (fit.overflows) warn.push(`The ${row.label} is too long for the page. Shorten it.`);
      p.textCentre("bold", fit.size, PAGE.w / 2 - 0.5, bandTop - (20 + i * 14), row.text);
    });
    if (identity.serviceLines.length > 2) warn.push("Only the first two services lines are printed.");
  }

  // Customer card and invoice-detail card
  border(p, X0, cardBottom, 294, CARD_H);
  border(p, 355, cardBottom, 194.38, CARD_H);
  p.color(NAVY);
  p.rect(X0, cardTop - 24, 294.7, 24);
  p.rect(355, cardTop - 24, 195.08, 24);
  p.color(WHITE);
  p.text("display", 11, 58, cardTop - 16, "BILL TO");
  p.text("display", 11, 371, cardTop - 16, "INVOICE DETAILS");

  p.color(NAVY);
  let ty = cardTop - 40;
  for (const ln of nameLines) {
    p.text("bold", 11.5, 58, ty, ln);
    ty -= 13.5;
  }
  p.color(SLATE);
  for (const ln of addrAll.slice(0, addrRoom)) {
    p.text("reg", 10.5, 58, ty, ln);
    ty -= 12.5;
  }

  const detail = (label: string, value: string | null, y: number) => {
    p.color(SLATE);
    p.text("bold", 10, 371, y, label);
    if (value) {
      p.color(NAVY);
      p.textRight("bold", 10.5, 535, y, value);
    }
  };
  detail("Invoice no:", data.number, cardTop - 42);
  detail("Date:", data.date, cardTop - 62);
  // No due date is set until payment terms are configured. An empty "Due:" asks the reader a question we cannot answer.
  if (data.dueDate) detail("Due:", data.dueDate, cardTop - 82);

  // Service address strip
  if (stripH > 0) {
    p.color(WARM);
    p.rect(X0, stripBottom, W, stripH);
    p.color(ORANGE);
    p.rect(X0, stripBottom, 4, stripH);
    p.color(DEEP_ORANGE);
    p.text("bold", 8, 58, stripTop - 15, stripLabel);
    p.color(NAVY);
    svcShown.forEach((ln, i) => p.text("bold", 11, 156, stripTop - 15 - i * 13, ln));
  }

  // -- Table, page by page ------------------------------------------------------------------------------------------
  let lastY = 0;
  pages.forEach((page, index) => {
    if (index > 0) {
      footer(index); // close the previous page's footer before starting the next
      p.newPage();
      background();
      p.color(NAVY);
      p.rect(28, 790, 539.5, 34);
      p.color(ORANGE);
      p.rect(28, 790, 5, 34);
      p.color(WHITE);
      if (identity.displayName) p.text("display", 16, X0, 802, identity.displayName);
      p.textRight("bold", 10.5, 549, 802, `Invoice ${data.number ?? ""} — continued`.replace("  ", " "));
    }
    const headingTop = index === 0 ? headTop : 770;
    tableHeading(headingTop);
    lastY = drawRows(page.rows, headingTop - HEAD_H);
  });

  // -- Totals and payment, on the last page -------------------------------------------------------------------------
  // With no lines (the blank), the table keeps an open body, as the master does.
  let y = rows.length > 0 ? lastY : lastY - 150;
  if (vatOn) {
    p.color(NAVY);
    p.textRight("bold", 10, COL.unitR, y - 16, "Subtotal (£):");
    p.textRight("reg", 10.5, COL.amountR, y - 16, poundsFromPence(data.subtotalPence));
    p.textRight("bold", 10, COL.unitR, y - 36, "VAT (£):");
    p.textRight("reg", 10.5, COL.amountR, y - 36, poundsFromPence(data.vatPence));
    y -= 44;
  }
  p.color(NAVY);
  p.rect(X0, y - 40, W, 40);
  p.color(WHITE);
  p.text("display", 15, 330, y - 26, "Total (£):");
  // A blank (no lines at all) shows an empty total, never a "£0.00" nobody charged.
  const total = data.lines.length > 0 ? poundsFromPence(data.totalPence) : "";
  const totalFit = fitOrOverflow("display", total, 20, 150, 10);
  if (totalFit.overflows) warn.push("The total is too wide for the total bar.");
  p.textRight("display", totalFit.size, COL.amountR, y - 27, total);
  y -= 40;
  hline(p, X0, y - 6, W, ORANGE, 0.8);
  y -= 14;

  if (termsLines.length > 0) {
    p.color(SLATE);
    termsLines.forEach((ln, i) => p.textCentre("ital", 9.5, PAGE.w / 2, y - 9 - i * 11, ln));
    y -= termsH;
  }

  if (payShown.length > 0) {
    const panelH = payH - 4;
    p.color(NAVY);
    p.rect(X0, y - panelH, W, panelH);
    p.color(DEEP_ORANGE);
    p.rect(X0, y - 28, W, 28);
    p.color(WHITE);
    p.text("display", 15, 58, y - 19, "Details for Payment");
    payShown.forEach((ln, i) => {
      const fit = fitOrOverflow("bold", ln, 12, 470, 8);
      if (fit.overflows) warn.push(`This payment detail is too wide for the panel: "${ln}".`);
      p.color(WHITE);
      p.text("bold", fit.size, 58, y - 28 - 17 - i * 17 + 3, ln);
    });
    y -= panelH;
  }

  footer(pageCount);
  return warn;
}
