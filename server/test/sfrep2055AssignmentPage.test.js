import assert from 'node:assert/strict';
import test from 'node:test';
import { buildDocumentFieldCandidates, classifyDocument } from '../src/services/documentIntelligence.js';
import { mergeCustomSubjectApplication, projectCustomSubjectDocuments } from '../src/services/customSubjectApplication.js';
import { buildSfrepReportExport, SFREP_2055_FORM_ID } from '../src/services/sfrepReportExport.js';
import { savedSfrepSubjectFields } from '../src/services/sfrepSavedReport.js';

const pages = [
  'E Street Appraisal\nOrder Information\nOrder Type: Residential Appraisal Order Number: 456\n'
  + 'Property Address: 100 EXAMPLE CT DALLAS TX 75253\nClient: Example Bank Client Address: 55 Test Way,\nAustin TX\n78701\n'
  + 'Vendor: Example Vendor Assigned On: 2030-01-01\nVendor Mailing Address: 99 Wrong Rd\n'
  + 'Loan Type: FHA Loan Number: 001234AB\nTransaction Type: Asset Management Legal Description: N/A\nFHA Case Number: 019-0001234',
  'Borrower Information\nBorrower 1: O’NEIL, JORDAN\nCo-Borrower: SMITH, taylor\nClient Instructions\nBorrower: Not The Borrower',
];
const accountId = '000123';
const assignmentFileId = 4;
const fieldsOf = report => Object.fromEntries(report.fields.map(field => [field.fieldId, field.value]));
const expected = {
  BorrowerName: 'O’NEIL, JORDAN & SMITH, taylor',
  LenderClientCompanyName: 'Example Bank',
  LenderClientCompanyUnparsedAddress: '55 Test Way, Austin TX 78701',
  AssignmentTypeOtherCheckBox: 'true',
  AssignmentTypeOtherDescription: 'Asset Management',
  FileNumber: '001234AB',
  CaseNumber: '019-0001234',
};
function fixture(source = pages) {
  const document_type = classifyDocument({ requestedType: 'other', pages: source });
  const candidates = buildDocumentFieldCandidates({ documentType: document_type, pages: source });
  return { id: 1, account_id: accountId, assignment_file_id: assignmentFileId, document_type,
    processing_status: 'reviewed', title: 'Synthetic Appraisal Order', file_name: 'order.pdf',
    subject_context: { accountId, address: '100 Example Ct', city: 'Dallas', postalCode: '75253' },
    candidates: candidates.map((field, index) => ({ ...field, id: index + 1, document_id: 1,
      confirmed_value: field.normalized_value, review_status: 'confirmed' })),
  };
}

test('labeled assignment-page facts survive review, save, and legacy 2055 XML export', () => {
  const document = fixture();
  assert.equal(document.document_type, 'engagement_letter');
  const candidates = new Map(document.candidates.map(candidate => [candidate.field_key, candidate]));
  assert.equal(candidates.get('borrower_name').page_number, 2);
  assert.equal(candidates.get('lender_client_address').page_number, 1);
  assert.equal(candidates.get('loan_number').page_number, 1);
  assert.equal(candidates.get('fha_case_number').page_number, 1);
  const documents = [document];
  const applied = mergeCustomSubjectApplication({ projection: projectCustomSubjectDocuments(documents) });
  assert.equal(applied.assignmentDetails.loan_number, '001234AB');
  assert.equal(applied.assignmentDetails.fha_case_number, '019-0001234');
  const saved = { accountId, assignmentFileId, assignmentRevision: 1, assignmentDetails: applied.assignmentDetails,
    subject: { value: applied.subject, revision: 1 }, evidence: { value: applied.evidence, revision: 1 }, documents };
  const savedReportFields = savedSfrepSubjectFields(saved, { accountId, assignmentFileId }).fields;
  const result = buildSfrepReportExport({ formId: SFREP_2055_FORM_ID, documents, savedReportFields });
  const fields = fieldsOf(result);
  for (const [key, value] of Object.entries(expected)) assert.equal(fields[key], value, key);
  assert.equal(fields.AssignmentTypePurchaseCheckBox, undefined);
  assert.equal(fields.AssignmentTypeRefinanceCheckBox, undefined);
  assert.match(result.reportXml, /O’NEIL, JORDAN &amp; SMITH, taylor/);
  for (const fieldId of ['FileNumber', 'CaseNumber']) {
    const field = result.fields.find(item => item.fieldId === fieldId);
    assert.equal(field.type, 'TextField');
    assert.equal(field.provenance.origin, 'reviewed_document');
  }
  const standard = fieldsOf(buildSfrepReportExport({ documents, savedReportFields }));
  assert.equal(standard.FileNumber, undefined);
  assert.equal(standard.CaseNumber, undefined);
});

test('unconfirmed identifiers, non-assignment evidence and appraiser-selected purpose cannot take over the report', () => {
  const document = fixture();
  delete document.candidates.find(item => item.field_key === 'loan_number').confirmed_value;
  document.candidates.find(item => item.field_key === 'loan_number').review_status = 'suggested';
  const wrong = { ...document, id: 2, document_type: 'mls_sheet',
    candidates: [{ id: 200, document_id: 2, field_key: 'loan_number', confirmed_value: '000099', review_status: 'confirmed' }] };
  const documents = [document, wrong];
  const applied = mergeCustomSubjectApplication({ assignmentDetails: { assignment_types: ['refinance'] },
    projection: projectCustomSubjectDocuments(documents) });
  assert.equal(applied.assignmentDetails.loan_number, undefined);
  assert.deepEqual(applied.assignmentDetails.assignment_types, ['refinance']);
  assert.equal(applied.assignmentDetails.assignment_explanation, undefined);
});

test('borrower labels support a single name without reordering a comma or taking instructions as evidence', () => {
  const document = fixture([pages[0], 'Borrower Information\nBorrower Name:\nvan Example, Jamie\nClient Instructions\nBorrower Name: Wrong Person']);
  assert.deepEqual(document.candidates.filter(item => item.field_key === 'borrower_name').map(item => item.normalized_value),
    ['van Example, Jamie']);
});
