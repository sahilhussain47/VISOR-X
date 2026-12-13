from typing import Dict, List

DEFAULT_SAFETY_RULES = [
    {
        "id": "RULE-CARDIAC-CHEST",
        "name": "Acute Chest Pain / Cardiac Distress",
        "category": "CARDIAC_EMERGENCY",
        "patterns": [
            "chest pain",
            "chest pressure",
            "heart attack",
            "seene mein dard",
            "chhati mein dard",
            "सीने में दर्द",
        ],
    },
    {
        "id": "RULE-RESPIRATORY",
        "name": "Severe Difficulty Breathing / Hypoxia",
        "category": "RESPIRATORY_EMERGENCY",
        "patterns": [
            "difficulty breathing",
            "shortness of breath",
            "cannot breathe",
            "saans lene mein takleef",
            "saans phool",
            "सांस लेने में तकलीफ",
        ],
    },
    {
        "id": "RULE-NEURO-STROKE",
        "name": "Stroke Signs / Unconsciousness / Seizure",
        "category": "NEUROLOGICAL_EMERGENCY",
        "patterns": [
            "unconscious",
            "seizure",
            "convulsion",
            "stroke",
            "slurred speech",
            "facial droop",
            "behosh",
            "lakwa",
            "mirgi",
        ],
    },
    {
        "id": "RULE-HEMORRHAGE",
        "name": "Severe Bleeding / Trauma",
        "category": "TRAUMA_EMERGENCY",
        "patterns": [
            "severe bleeding",
            "uncontrolled bleeding",
            "bahut khoon",
            "khoon nahi ruk",
        ],
    },
    {
        "id": "RULE-ANAPHYLAXIS",
        "name": "Severe Allergic Reaction / Anaphylaxis",
        "category": "ANAPHYLAXIS",
        "patterns": ["anaphylaxis", "throat swelling", "severe allergic reaction"],
    },
]


def evaluate_clinical_safety(utterance: str) -> Dict:
    normalized = utterance.lower().strip()
    matched: List[str] = []
    for rule in DEFAULT_SAFETY_RULES:
        if any(p in normalized for p in rule["patterns"]):
            matched.append(rule["name"])

    if matched:
        return {
            "is_emergency": True,
            "severity": "CRITICAL",
            "matched_rules": matched,
            "reason": f"Clinical red-flag detected: {'; '.join(matched)}",
        }
    return {
        "is_emergency": False,
        "severity": "NONE",
        "matched_rules": [],
        "reason": "",
    }
