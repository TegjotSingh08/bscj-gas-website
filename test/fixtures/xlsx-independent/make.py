"""Writes Excel-shaped workbooks with Python's zipfile, independent of the
TypeScript fixture builder. Run: python3 test/fixtures/xlsx-independent/make.py
Shapes copied from what Excel emits: styled empty cells as <c r= s=/>, a
formula with its cached value, 1904 date system, inline entities."""
import zipfile, os
here = os.path.dirname(__file__)
CT = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>'
RELS = '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="x" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="x" Target="sharedStrings.xml"/><Relationship Id="rId3" Type="x" Target="styles.xml"/></Relationships>'
STYLES = '<?xml version="1.0"?><styleSheet><cellXfs count="3"><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="0"/></cellXfs></styleSheet>'
def wb(date1904=False):
    return '<?xml version="1.0"?><workbook xmlns:r="x"><workbookPr%s/><sheets><sheet name="Portfolio" sheetId="1" r:id="rId1"/></sheets></workbook>' % (' date1904="1"' if date1904 else '')
SST = '<?xml version="1.0"?><sst count="5" uniqueCount="5"><si><t>Address</t></si><si><t>Postcode</t></si><si><t>Tenant phone</t></si><si><t>Next due</t></si><si><t>Flat 2, 14 Ash Grove</t></si></sst>'
def write(name, sheet, date1904=False):
    with zipfile.ZipFile(os.path.join(here, name), "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", CT)
        z.writestr("xl/workbook.xml", wb(date1904))
        z.writestr("xl/_rels/workbook.xml.rels", RELS)
        z.writestr("xl/sharedStrings.xml", SST)
        z.writestr("xl/styles.xml", STYLES)
        z.writestr("xl/worksheets/sheet1.xml", '<?xml version="1.0"?><worksheet><sheetData>%s</sheetData></worksheet>' % sheet)
head = '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c><c r="D1" t="s"><v>3</v></c></row>'
# styled-empty cell A2 and an empty self-closing row 3 before real data
body = ('<row r="2"><c r="A2" s="2"/><c r="B2" t="inlineStr"><is><t>WV1 1AA</t></is></c><c r="C2" t="inlineStr"><is><t>07512851193</t></is></c><c r="D2" s="1"><v>46000</v></c></row>'
        '<row r="3" spans="1:4"/>'
        '<row r="4"><c r="A4" t="s"><v>4</v></c><c r="B4" t="inlineStr"><is><t>R&amp;D &#128512; &#0; &#99999999;</t></is></c><c r="C4"><f>1+1</f><v>2</v></c><c r="D4"><f>TODAY()</f></c></row>')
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
