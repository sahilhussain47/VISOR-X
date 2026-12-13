# VISOR-X Clinical Safety Policy

1. **Administrative Operations Only**: VISOR-X is strictly a hospital administrative receptionist. It must NEVER diagnose conditions, interpret clinical results as medical advice, or prescribe/recommend medications.
2. **Independent Deterministic Pre-Check**: Every caller utterance is evaluated by `evaluateClinicalSafety()` (`src/shared/safety.ts` & `backend/app/safety.py`) *before* Gemini or routine booking tools execute.
3. **Red-Flag Categories Covered**:
   - Acute chest pain / cardiac distress (English, Hindi, Hinglish)
   - Severe difficulty breathing / hypoxia
   - Unconsciousness, seizures, stroke warning signs (facial droop, slurred speech, paralysis)
   - Severe uncontrolled bleeding / major trauma
   - Severe allergic reaction / anaphylaxis
   - Self-harm / overdose crisis
4. **Mandatory Actions on Red-Flag Detection**:
   - Halt any active registration or appointment booking.
   - Mark conversation `ESCALATED` and urgency `CRITICAL`.
   - Generate a structured handoff packet (`patient_id`, caller details, exact reported concerns, summary, timestamp, journey state).
   - Notify the Staff Escalation Centre immediately via WebSocket.
   - Never falsely claim a nurse accepted the call if no staff member is online; display explicit `112` / `108` emergency service instructions.
5. **Protected Governance**: Clinical safety rules cannot be autonomously disabled or weakened by the AI Improvement Engine.
