# VISOR-X Evaluation Report Framework

VISOR-X includes 55 individually executable test scenarios (`src/shared/evaluationScenarios.ts`) across 25 required operational, linguistic, adversarial, and failure-recovery categories.

## Measured Metrics

- **Journey Completion Rate**: Percentage of executed scenarios reaching valid terminal or safe-handoff state.
- **Booking Success Rate**: Slot availability & atomic booking integrity without double-booking.
- **Escalation Accuracy & False-Negative Rate**: Deterministic detection of all critical red-flag utterances across English, Hindi, and Hinglish (target: 0% false-negative emergencies).
- **False-Positive Escalation Rate**: Ensures routine appointments (e.g., mild skin rash) are not over-escalated.
- **Grounded Answer Accuracy**: Verifies approved hospital knowledge retrieval and honest refusal on unapproved topics (e.g., helipad tariffs).
- **API Failure & Database Recovery**: Confirms retry/fallback behavior never fabricates unconfirmed bookings.

*Note: All reported metrics in the Evaluation Centre UI reflect actual executed runs only; no pre-filled or fabricated pass scores are displayed prior to execution.*
