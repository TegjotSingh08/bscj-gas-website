"""Writes Excel-shaped workbooks with Python's zipfile, independent of the
TypeScript fixture builder. Run: python3 test/fixtures/xlsx-independent/make.py
Shapes copied from what Excel emits: styled empty cells as <c r= s=/>, a
formula with its cached value, 1904 date system, inline entities."""
import zipfile, os
here = os.path.dirname(__file__)
M = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
RN = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
PR = "http://schemas.openxmlformats.org/package/2006/relationships"
CT = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>'
RELS = '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="x" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="x" Target="sharedStrings.xml"/><Relationship Id="rId3" Type="x" Target="styles.xml"/></Relationships>'
STYLES = '<?xml version="1.0"?><styleSheet xmlns="%s">'%M+'<cellXfs count="3"><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="0"/></cellXfs></styleSheet>'
def wb(date1904=False):
    return '<?xml version="1.0"?><workbook xmlns="%s" xmlns:r="%s"><workbookPr%s/><sheets><sheet name="Portfolio" sheetId="1" r:id="rId1"/></sheets></workbook>' % (M, RN, ' date1904="1"' if date1904 else '')
SST = '<?xml version="1.0"?><sst xmlns="%s" count="5" uniqueCount="5"><si><t>Address</t></si><si><t>Postcode</t></si><si><t>Tenant phone</t></si><si><t>Next due</t></si><si><t>Flat 2, 14 Ash Grove</t></si></sst>' % M
def write(name, sheet, date1904=False):
    with zipfile.ZipFile(os.path.join(here, name), "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", CT)
        z.writestr("xl/workbook.xml", wb(date1904))
        z.writestr("xl/_rels/workbook.xml.rels", RELS)
        z.writestr("xl/sharedStrings.xml", SST)
        z.writestr("xl/styles.xml", STYLES)
        z.writestr("xl/worksheets/sheet1.xml", '<?xml version="1.0"?><worksheet xmlns="%s"><sheetData>%s</sheetData></worksheet>' % (M, sheet))
head = '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c><c r="D1" t="s"><v>3</v></c></row>'
# styled-empty cell A2 and an empty self-closing row 3 before real data
body = ('<row r="2"><c r="A2" s="2"/><c r="B2" t="inlineStr"><is><t>WV1 1AA</t></is></c><c r="C2" t="inlineStr"><is><t>07512851193</t></is></c><c r="D2" s="1"><v>46000</v></c></row>'
        '<row r="3" spans="1:4"/>'
        '<row r="4"><c r="A4" t="s"><v>4</v></c><c r="B4" t="inlineStr"><is><t>R&amp;D &#128512;</t></is></c><c r="C4"><f>1+1</f><v>2</v></c><c r="D4"><f>TODAY()</f></c></row>')
write("styled-empty-cells.xlsx", head + body)
write("date1904.xlsx", head + '<row r="2"><c r="A2" t="s"><v>4</v></c><c r="D2" s="1"><v>44538</v></c></row>', date1904=True)

# Hostile archives (tiny on disk): one part over the per-part cap, and many
# in-cap parts whose sum is over the total cap. Generated, not committed large.
def bomb(name, parts, size):
    with zipfile.ZipFile(os.path.join(here, name), "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", CT)
        z.writestr("xl/workbook.xml", wb())
        for i in range(parts):
            z.writestr("xl/worksheets/s%d.xml" % i, b"\0" * size)
bomb("bomb-single-part.xlsx", 1, 40 * 1024 * 1024)
bomb("bomb-total.xlsx", 5, 20 * 1024 * 1024)

# Namespace-prefixed workbook (some writers emit x:/ns0: prefixes instead of a
# default namespace). Also carries an unrelated element sharing a local name
# ("x14:row"-style) that must NOT be read as data, and a relationships
# namespace prefix other than "r".
M = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
RN = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
PR = "http://schemas.openxmlformats.org/package/2006/relationships"
with zipfile.ZipFile(os.path.join(here, "prefixed-namespaces.xlsx"), "w", zipfile.ZIP_DEFLATED) as z:
    z.writestr("[Content_Types].xml", CT)
    z.writestr("xl/workbook.xml", '<?xml version="1.0"?><x:workbook xmlns:x="%s" xmlns:rel="%s"><x:sheets><x:sheet name="Portfolio" sheetId="1" rel:id="rId1"/></x:sheets></x:workbook>' % (M, RN))
    z.writestr("xl/_rels/workbook.xml.rels", '<?xml version="1.0"?><p:Relationships xmlns:p="%s"><p:Relationship Id="rId1" Type="x" Target="worksheets/sheet1.xml"/></p:Relationships>' % PR)
    z.writestr("xl/worksheets/sheet1.xml", '<?xml version="1.0"?><x:worksheet xmlns:x="%s" xmlns:o="urn:other"><x:sheetData><x:row r="1"><x:c r="A1" t="inlineStr"><x:is><x:t>Address</x:t></x:is></x:c><x:c r="B1" t="inlineStr"><x:is><x:t>Postcode</x:t></x:is></x:c></x:row><o:row r="2"><o:c r="A2" t="inlineStr"><o:is><o:t>NOT DATA</o:t></o:is></o:c></o:row><x:row r="3"><x:c r="A3" t="inlineStr"><x:is><x:t>14 Ash Grove</x:t></x:is></x:c><x:c r="B3" s="0"/><x:c r="C3" t="inlineStr"><x:is><x:t>after</x:t></x:is></x:c></x:row></x:sheetData></x:worksheet>' % M)


# ---- namespace-scope and hostile-XML fixtures (sheet part only varies) ----
def simple(name, sheet_xml):
    with zipfile.ZipFile(os.path.join(here, name), "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", CT)
        z.writestr("xl/workbook.xml", wb())
        z.writestr("xl/_rels/workbook.xml.rels", RELS)
        z.writestr("xl/worksheets/sheet1.xml", sheet_xml)
HDR = '<?xml version="1.0"?>'
def irow(r, *vals, p=""):
    cs = "".join('<%sc r="%s%d" t="inlineStr"><%sis><%st>%s</%st></%sis></%sc>' % (p, "ABC"[i], r, p, p, v, p, p, p) for i, v in enumerate(vals))
    return '<%srow r="%d">%s</%srow>' % (p, r, cs, p)

# 1. A legitimate rebinding: the root binds x to an unrelated namespace; sheetData
#    rebinds x to spreadsheetml, so its x:row elements ARE rows.
simple("ns-rebound-legit.xlsx", HDR + '<worksheet xmlns="%s" xmlns:x="urn:unrelated"><x:note>ignored</x:note><sheetData xmlns:x="%s">%s%s</sheetData></worksheet>' % (M, M, irow(1, "Address", "Postcode", p="x:"), irow(2, "14 Ash Grove", "WV1 1AA", p="x:")))
# 2. Root binds x to spreadsheetml; one row rebinds x to a foreign namespace
#    and must not be read; the other rows are real.
simple("ns-rebound-foreign.xlsx", HDR + '<x:worksheet xmlns:x="%s"><x:sheetData>%s<x:row xmlns:x="urn:foreign" r="2"><x:c r="A2" t="inlineStr"><x:is><x:t>FOREIGN</x:t></x:is></x:c></x:row>%s</x:sheetData></x:worksheet>' % (M, irow(1, "Address", "Postcode", p="x:"), irow(3, "14 Ash Grove", "WV1 1AA", p="x:")))
# 3. Default namespace is spreadsheetml; a row in a different default namespace.
simple("ns-default-foreign.xlsx", HDR + '<worksheet xmlns="%s"><sheetData>%s<row xmlns="urn:foreign" r="2"><c r="A2" t="inlineStr"><is><t>FOREIGN</t></is></c></row>%s</sheetData></worksheet>' % (M, irow(1, "Address", "Postcode"), irow(3, "14 Ash Grove", "WV1 1AA")))
# 4. Undeclared prefix (not namespace-well-formed).
simple("ns-undeclared-prefix.xlsx", HDR + '<worksheet xmlns="%s"><sheetData><q:row r="1"><c r="A1"><v>1</v></c></q:row></sheetData></worksheet>' % M)
# 5. DOCTYPE with an internal entity (never expanded; refused).
simple("xml-doctype-entity.xlsx", '<?xml version="1.0"?><!DOCTYPE worksheet [<!ENTITY a "AAAA"><!ENTITY b "&a;&a;&a;&a;">]><worksheet xmlns="%s"><sheetData>%s</sheetData></worksheet>' % (M, irow(1, "&b;", "x")))
# 6. An invalid character reference.
simple("xml-bad-reference.xlsx", HDR + '<worksheet xmlns="%s"><sheetData>%s</sheetData></worksheet>' % (M, irow(1, "bad &#0; here", "&#99999999;")))
# 7. External-looking relationship + external entity attempt in a part.
simple("xml-external-entity.xlsx", '<?xml version="1.0"?><!DOCTYPE worksheet [<!ENTITY x SYSTEM "file:///etc/passwd">]><worksheet xmlns="%s"><sheetData>%s</sheetData></worksheet>' % (M, irow(1, "&x;")))


# ---- the demo workbook shipped for docs/DEMO_SCRIPT.md (valid namespaces) ----
def demo(path, rows):
    sheet = ""
    for i, r in enumerate(rows, 1):
        if not r: continue
        sheet += '<row r="%d">' % i + "".join('<c r="%s%d" t="inlineStr"><is><t>%s</t></is></c>' % ("ABCDEFGH"[j], i, v.replace("&", "&amp;")) for j, v in enumerate(r) if v != "") + "</row>"
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", CT)
        z.writestr("xl/workbook.xml", wb())
        z.writestr("xl/_rels/workbook.xml.rels", RELS)
        z.writestr("xl/worksheets/sheet1.xml", HDR + '<worksheet xmlns="%s"><sheetData>%s</sheetData></worksheet>' % (M, sheet))
demo(os.path.join(here, "..", "..", "..", "docs", "acceptance", "xlsx", "agency-b-portfolio.xlsx"), [
    ["Fictional Agency B - portfolio export"],
    ["House", "Road", "City", "PC", "Landlord", "Email", "Tenant", "Tenant phone"],
    ["3", "Bee Street", "Wolverhampton", "WV7 7BB", "B Landlord", "b1@fixture.example.invalid", "T One", "07000000001"],
    [],
    ["5", "Bee Street", "Wolverhampton", "WV7 7BB", "B Landlord", "b1@fixture.example.invalid", "", ""],
    ["7", "Bee Street", "Wolverhampton", "WV7 7BB", "C Landlord", "c1@fixture.example.invalid", "T Two", "07000000002"]])
