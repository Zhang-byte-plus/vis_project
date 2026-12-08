"""Inspect actual file signatures and schemas without trusting extensions."""
from pathlib import Path
import csv, itertools, json, zipfile
import xml.etree.ElementTree as ET

NS = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'

def rows(path):
    if zipfile.is_zipfile(path):
        with zipfile.ZipFile(path) as book:
            strings = []
            if 'xl/sharedStrings.xml' in book.namelist():
                with book.open('xl/sharedStrings.xml') as stream:
                    for _, element in ET.iterparse(stream, events=('end',)):
                        if element.tag == NS + 'si':
                            strings.append(''.join(element.itertext())); element.clear()
            sheet = sorted(n for n in book.namelist() if n.startswith('xl/worksheets/sheet') and n.endswith('.xml'))[0]
            with book.open(sheet) as stream:
                for _, element in ET.iterparse(stream, events=('end',)):
                    if element.tag != NS + 'row': continue
                    result = []
                    for cell in element.findall(NS+'c'):
                        col = ''.join(c for c in cell.attrib.get('r','A') if c.isalpha())
                        index = 0
                        for letter in col: index = index*26 + ord(letter)-64
                        while len(result)<index: result.append(None)
                        value = cell.find(NS+'v')
                        if cell.attrib.get('t') == 's': value = strings[int(value.text)] if value is not None else None
                        elif cell.attrib.get('t') == 'inlineStr': value = ''.join(cell.find(NS+'is').itertext())
                        else: value = value.text if value is not None else None
                        result[index-1] = value
                    yield result
                    element.clear()
    else:
        with path.open(encoding='utf-8-sig', newline='') as stream: yield from csv.reader(stream)

if __name__=='__main__':
    for path in Path('data/raw/xiamen').rglob('*.csv'):
        print(path.relative_to('data/raw/xiamen'), 'OOXML' if zipfile.is_zipfile(path) else 'CSV')
        for row in itertools.islice(rows(path), 4): print(json.dumps(row, ensure_ascii=False))
