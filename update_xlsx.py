import openpyxl
from openpyxl import Workbook
import csv

wb = Workbook()
ws = wb.active
ws.title = 'Students'

csv_file = r'C:\Users\Eku\Documents\GitHub\admin_portal_web\students_import.csv'
xlsx_file = r'C:\Users\Eku\Documents\GitHub\admin_portal_web\students_import.xlsx'

with open(csv_file, 'r', encoding='utf-8') as f:
    reader = csv.reader(f)
    for row in reader:
        ws.append(row)

wb.save(xlsx_file)
print(f"Successfully updated {xlsx_file}")
