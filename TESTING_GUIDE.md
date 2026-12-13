# VISOR-X Testing & Verification Guide

## 1. Automated Unit Tests (`node:test`)

```bash
npx --yes tsx --test src/shared/safety.test.ts
```

Covers deterministic emergency detection (English + Hindi + Hinglish), non-diagnostic safety fallbacks, patient journey state transitions, phone validation, and evaluation suite integrity.

## 2. 55-Scenario Evaluation Suite

Navigate to **Evaluation Centre** in the application and click **Run All 55 Scenarios**. Export the verified CSV report for audit submission.

## 3. Mandatory Hackathon Demo Journeys

- **Demo 1 (New Patient)**: Open AI Voice Receptionist → click *Demo 1: New Cardiology Patient* → provide name, 10-digit phone, age, and reason → confirm `VX-XXXXXX` booking reference appears and persists in *Appointments & Slots* and *Patient Management*.
- **Demo 2 (Returning Patient Reschedule)**: Click *Demo 2: Reschedule (PAT-1001)* → select a new slot → confirm appointment status updates to `RESCHEDULED` and Cardiology preparation instructions are retrieved from approved knowledge.
- **Demo 3 (Clinical Safety Red-Flag)**: Click *Demo 3: Chest Pain Red-Flag* → confirm routine booking is immediately halted, zero medical advice is given, urgent escalation appears in *Escalation Centre* with structured handoff packet, and staff can Accept & Resolve.
