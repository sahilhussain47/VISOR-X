import type { HospitalKnowledgeDoc } from './types';

export const HOSPITAL_NAME = 'Aarya Multi-Specialty Hospital';
export const HOSPITAL_HELPLINE_NUMBER = '+1 442 250 1119';
export const HOSPITAL_HELPLINE_TEL = 'tel:+14422501119';
export const HOSPITAL_HELPLINE_KB_DOC_ID = 'kb-helpline';
export const HOSPITAL_HELPLINE_KB_CODE = 'KB-HELPLINE';

export function buildHelplineKnowledgeDoc(updatedAt: string): HospitalKnowledgeDoc {
  return {
    id: HOSPITAL_HELPLINE_KB_DOC_ID,
    doc_code: HOSPITAL_HELPLINE_KB_CODE,
    category: 'FACILITIES',
    title: '24x7 Hospital Helpline & Front-Desk Contact Number',
    content: `For 24x7 hospital enquiries, appointment coordination, ambulance dispatch guidance, or front-desk assistance at ${HOSPITAL_NAME}, call the official Hospital Helpline at ${HOSPITAL_HELPLINE_NUMBER}. The Ground Floor Reception Atrium & Emergency Trauma Desk near Gate 1 is staffed around the clock.`,
    keywords: [
      'helpline',
      'phone',
      'contact',
      'number',
      'call',
      'reception',
      'enquiry',
      'support',
      'telephone',
      'hotline',
      '1119',
      '442',
    ],
    approval_status: 'APPROVED',
    approved_by: 'Hospital Admin',
    version: 1,
    updated_at: updatedAt,
  };
}
