-- VISOR-X Fictional Demonstration Seed Data
-- Hospital: Aarya Multi-Specialty Hospital (Demo System)

INSERT INTO departments (id, code, name, floor_location, opd_hours, description, phone_ext, is_emergency_capable) VALUES
  ('11111111-1111-1111-1111-111111111101', 'CARD', 'Cardiology', '2nd Floor, East Wing', '09:00 AM - 06:00 PM (Mon-Sat)', 'Non-invasive cardiology, ECG, echocardiography, hypertension and preventive heart care.', '201', TRUE),
  ('11111111-1111-1111-1111-111111111102', 'NEUR', 'Neurology', '3rd Floor, East Wing', '09:30 AM - 05:30 PM (Mon-Sat)', 'Stroke care, migraine clinic, epilepsy management, and nerve conduction diagnostics.', '301', TRUE),
  ('11111111-1111-1111-1111-111111111103', 'ORTH', 'Orthopaedics', '1st Floor, West Wing', '09:00 AM - 07:00 PM (Mon-Sat)', 'Joint care, sports injuries, fracture management, and physiotherapy coordination.', '104', FALSE),
  ('11111111-1111-1111-1111-111111111104', 'DERM', 'Dermatology', '1st Floor, North Wing', '10:00 AM - 06:00 PM (Mon-Sat)', 'Clinical dermatology, allergy testing, and outpatient skin procedures.', '108', FALSE),
  ('11111111-1111-1111-1111-111111111105', 'GENM', 'General Medicine', 'Ground Floor, Main Block', '08:00 AM - 08:00 PM (Mon-Sun)', 'Primary outpatient consultations, fever clinic, diabetes and thyroid follow-up.', '101', TRUE),
  ('11111111-1111-1111-1111-111111111106', 'PAED', 'Paediatrics', '2nd Floor, West Wing', '09:00 AM - 06:00 PM (Mon-Sat)', 'Child wellness, immunisation schedule, and paediatric outpatient care.', '208', FALSE)
ON CONFLICT (code) DO NOTHING;

INSERT INTO doctors (id, department_id, doctor_code, full_name, specialisation, qualification, languages, consultation_fee_inr, room_number) VALUES
  ('22222222-2222-2222-2222-222222222201', '11111111-1111-1111-1111-111111111101', 'DOC-CARD-01', 'Dr. Rajesh Sharma', 'Interventional & Preventive Cardiology', 'MD, DM (Cardiology)', ARRAY['English', 'Hindi'], 1200, 'OPD-204'),
  ('22222222-2222-2222-2222-222222222202', '11111111-1111-1111-1111-111111111101', 'DOC-CARD-02', 'Dr. Ananya Deshmukh', 'Clinical Cardiology & Echocardiography', 'MD, DNB (Cardiology)', ARRAY['English', 'Hindi', 'Marathi'], 1000, 'OPD-206'),
  ('22222222-2222-2222-2222-222222222203', '11111111-1111-1111-1111-111111111102', 'DOC-NEUR-01', 'Dr. Priya Sharma', 'Neurology & Headache Disorders', 'MD, DM (Neurology)', ARRAY['English', 'Hindi'], 1100, 'OPD-302'),
  ('22222222-2222-2222-2222-222222222204', '11111111-1111-1111-1111-111111111103', 'DOC-ORTH-01', 'Dr. Vikram Nair', 'Orthopaedic & Joint Care', 'MS (Ortho)', ARRAY['English', 'Hindi', 'Malayalam'], 900, 'OPD-112'),
  ('22222222-2222-2222-2222-222222222205', '11111111-1111-1111-1111-111111111104', 'DOC-DERM-01', 'Dr. Kavita Iyer', 'Clinical Dermatology', 'MD (Dermatology)', ARRAY['English', 'Hindi', 'Tamil'], 800, 'OPD-118'),
  ('22222222-2222-2222-2222-222222222206', '11111111-1111-1111-1111-111111111105', 'DOC-GENM-01', 'Dr. Arvind Kulkarni', 'Internal Medicine & Diabetology', 'MD (General Medicine)', ARRAY['English', 'Hindi'], 700, 'OPD-005'),
  ('22222222-2222-2222-2222-222222222207', '11111111-1111-1111-1111-111111111106', 'DOC-PAED-01', 'Dr. Meera Krishnan', 'Paediatrics & Immunisation', 'MD (Paediatrics)', ARRAY['English', 'Hindi'], 750, 'OPD-214')
ON CONFLICT (doctor_code) DO NOTHING;

INSERT INTO patients (id, patient_uid, full_name, phone_number, age, gender, preferred_language, is_verified) VALUES
  ('33333333-3333-3333-3333-333333333301', 'PAT-1001', 'Rohan Verma', '9876543210', 42, 'Male', 'Hinglish', TRUE),
  ('33333333-3333-3333-3333-333333333302', 'PAT-1002', 'Sunita Kapoor', '9811223344', 56, 'Female', 'Hindi', TRUE),
  ('33333333-3333-3333-3333-333333333303', 'PAT-1003', 'Aarav Mehta', '9820112233', 29, 'Male', 'English', TRUE)
ON CONFLICT (patient_uid) DO NOTHING;

INSERT INTO hospital_knowledge (doc_code, category, title, content, keywords, approval_status, approved_by) VALUES
  ('KB-PREP-CARD', 'PREPARATION', 'Cardiology Consultation & ECG Preparation', 'For Cardiology consultations and routine ECG/2D Echo, please carry all previous heart reports, current medication list, and arrive 15 minutes prior to your slot. Fast for 4 hours only if a lipid profile blood test was specifically advised; normal breakfast and regular prescribed blood pressure medicines should be taken unless instructed otherwise.', ARRAY['cardiology', 'ecg', 'echo', 'preparation', 'fasting'], 'APPROVED', 'Dr. Rajesh Sharma'),
  ('KB-PREP-LAB', 'PREPARATION', 'Fasting Blood Test Guidelines', 'Fasting lipid profile and fasting blood glucose require 8 to 10 hours of overnight fasting. Plain water is permitted. Morning blood collection counter opens at 07:00 AM on the Ground Floor.', ARRAY['blood test', 'fasting', 'lab', 'glucose', 'lipid'], 'APPROVED', 'Medical Superintendent'),
  ('KB-VISITING', 'VISITING_HOURS', 'OPD & Inpatient Visiting Hours', 'Outpatient clinics operate 08:00 AM to 08:00 PM Monday to Saturday (General Medicine open Sundays 09:00 AM - 02:00 PM). Inpatient ward visiting hours are 04:00 PM to 07:00 PM daily, maximum 2 visitors per patient.', ARRAY['visiting', 'hours', 'timing', 'sunday', 'opd'], 'APPROVED', 'Hospital Admin'),
  ('KB-FACILITIES', 'FACILITIES', 'Parking, Pharmacy & Cashless Desk', '24x7 Pharmacy and Emergency Trauma Desk are on the Ground Floor near Gate 1. Basement B1/B2 valet parking is available. Insurance & TPA cashless desk operates 09:00 AM to 06:00 PM on the Ground Floor.', ARRAY['parking', 'pharmacy', 'insurance', 'cashless', 'tpa'], 'APPROVED', 'Hospital Admin'),
  ('KB-HELPLINE', 'FACILITIES', '24x7 Hospital Helpline & Front-Desk Contact Number', 'For 24x7 hospital enquiries, appointment coordination, or front-desk assistance at Aarya Multi-Specialty Hospital, call the official Hospital Helpline at +1 442 250 1119.', ARRAY['helpline', 'phone', 'contact', 'number', 'call', 'reception', 'enquiry', 'support', 'telephone'], 'APPROVED', 'Hospital Admin')
ON CONFLICT (doc_code) DO NOTHING;
