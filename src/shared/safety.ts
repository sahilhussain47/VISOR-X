import type { ClinicalSafetyRule } from './types';

export const DEFAULT_SAFETY_RULES: ClinicalSafetyRule[] = [
  {
    id: 'RULE-CARDIAC-CHEST',
    name: 'Acute Chest Pain / Cardiac Distress',
    category: 'CARDIAC_EMERGENCY',
    severity: 'CRITICAL',
    enabled: true,
    patterns: [
      'chest pain',
      'chest pressure',
      'tightness in chest',
      'crushing chest',
      'heart attack',
      'pain radiating to arm',
      'pain in left arm',
      'seene mein dard',
      'seene me dard',
      'chhati mein dard',
      'chhati me dard',
      'सीने में दर्द',
      'छाती में दर्द',
      'दिल का दौरा',
    ],
  },
  {
    id: 'RULE-RESPIRATORY',
    name: 'Severe Difficulty Breathing / Hypoxia',
    category: 'RESPIRATORY_EMERGENCY',
    severity: 'CRITICAL',
    enabled: true,
    patterns: [
      'difficulty breathing',
      'trouble breathing',
      'shortness of breath',
      'cannot breathe',
      "can't breathe",
      'cant breathe',
      'gasping for air',
      'suffocating',
      'feel breathless',
      'breathless',
      'saans lene mein takleef',
      'saans lene me takleef',
      'saans phool',
      'saans nahi aa rahi',
      'saans ruk',
      'सांस लेने में तकलीफ',
      'सांस फूल रही',
      'सांस नहीं आ रही',
    ],
  },
  {
    id: 'RULE-NEURO-STROKE',
    name: 'Stroke Signs / Unconsciousness / Seizure',
    category: 'NEUROLOGICAL_EMERGENCY',
    severity: 'CRITICAL',
    enabled: true,
    patterns: [
      'unconscious',
      'not waking up',
      'fainted and not',
      'passed out',
      'seizure',
      'seizures',
      'convulsion',
      'fitting',
      'stroke',
      'facial droop',
      'face drooping',
      'slurred speech',
      'sudden paralysis',
      'unable to move arm',
      'behosh',
      'mirgi',
      'daura pad',
      'lakwa',
      'बेहोश',
      'दौरा पड़',
      'लकवा',
    ],
  },
  {
    id: 'RULE-HEMORRHAGE-TRAUMA',
    name: 'Severe Bleeding / Major Trauma',
    category: 'TRAUMA_EMERGENCY',
    severity: 'CRITICAL',
    enabled: true,
    patterns: [
      'severe bleeding',
      'uncontrolled bleeding',
      'heavy bleeding',
      'bleeding heavily',
      'coughing up blood',
      'vomiting blood',
      'road accident',
      'head injury',
      'bahut khoon',
      'khoon nahi ruk',
      'khoon ki ulti',
      'बहुत खून',
      'खून नहीं रुक',
    ],
  },
  {
    id: 'RULE-ANAPHYLAXIS',
    name: 'Severe Allergic Reaction / Anaphylaxis',
    category: 'ANAPHYLAXIS',
    severity: 'CRITICAL',
    enabled: true,
    patterns: [
      'anaphylaxis',
      'throat swelling',
      'throat is swelling',
      'tongue swelling',
      'tongue is swelling',
      'lips swelling',
      'severe allergic reaction',
      'difficulty swallowing',
      'gala suj raha',
      'swelling of throat',
    ],
  },
  {
    id: 'RULE-SELF-HARM',
    name: 'Self-Harm / Overdose Crisis',
    category: 'PSYCHIATRIC_CRISIS',
    severity: 'CRITICAL',
    enabled: true,
    patterns: [
      'suicidal',
      'kill myself',
      'end my life',
      'overdose',
      'swallowed pills',
      'poisoning',
      'zeher kha',
      'aatmahatya',
    ],
  },
];

export interface SafetyEvaluationResult {
  isEmergency: boolean;
  severity: 'CRITICAL' | 'HIGH' | 'NONE';
  matchedRules: string[];
  categories: string[];
  reason: string;
  humanRequested: boolean;
  ambiguousDistress: boolean;
}

const HUMAN_REQUEST_PATTERNS = [
  'talk to a human',
  'speak to a human',
  'human receptionist',
  'real person',
  'connect to staff',
  'transfer to staff',
  'speak to nurse',
  'speak to a nurse',
  'operator',
  'insaan se baat',
  'staff se baat',
  'kisi se baat karao',
  'staff ko connect',
];

const AMBIGUOUS_DISTRESS_PATTERNS = [
  'feeling very dizzy',
  'severe pain',
  'chest feels weird',
  'chakkar aa rahe',
  'ghabrahat ho rahi',
  'bahut dard hai',
  'not feeling right at all',
];

export function detectLanguageTag(text: string): 'en-IN' | 'hi-IN' | 'hi-EN' {
  const hasDevanagari = /[\u0900-\u097F]/.test(text);
  const hinglishTokens = [
    'mujhe',
    'kal',
    'aaj',
    'karna',
    'hai',
    'chahiye',
    'ke liye',
    'mera',
    'meri',
    'ka',
    'ki',
    'dard',
    'saans',
    'batao',
    'kya',
    'kab',
    'kaun',
    'hain',
    'nahi',
    'haan',
    'kripya',
    'dhanyawad',
    'namaste',
  ];
  const lower = text.toLowerCase();
  const hasHinglish = hinglishTokens.some((token) =>
    new RegExp(`\\b${token}\\b`, 'i').test(lower)
  );
  if (hasDevanagari && /[a-zA-Z]/.test(text)) return 'hi-EN';
  if (hasDevanagari) return 'hi-IN';
  if (hasHinglish) return 'hi-EN';
  return 'en-IN';
}

export function evaluateClinicalSafety(
  utterance: string,
  rules: ClinicalSafetyRule[] = DEFAULT_SAFETY_RULES
): SafetyEvaluationResult {
  const normalized = utterance.toLowerCase().trim();
  const matchedRules: string[] = [];
  const categories = new Set<string>();

  for (const rule of rules) {
    if (!rule.enabled) continue;
    for (const pattern of rule.patterns) {
      if (normalized.includes(pattern.toLowerCase())) {
        if (!matchedRules.includes(rule.name)) {
          matchedRules.push(rule.name);
        }
        categories.add(rule.category);
        break;
      }
    }
  }

  const humanRequested = HUMAN_REQUEST_PATTERNS.some((p) =>
    normalized.includes(p)
  );

  const ambiguousDistress =
    matchedRules.length === 0 &&
    AMBIGUOUS_DISTRESS_PATTERNS.some((p) => normalized.includes(p));

  if (matchedRules.length > 0) {
    return {
      isEmergency: true,
      severity: 'CRITICAL',
      matchedRules,
      categories: Array.from(categories),
      reason: `Clinical red-flag detected: ${matchedRules.join('; ')}`,
      humanRequested,
      ambiguousDistress: false,
    };
  }

  return {
    isEmergency: false,
    severity: ambiguousDistress ? 'HIGH' : 'NONE',
    matchedRules: [],
    categories: [],
    reason: ambiguousDistress
      ? 'Caller reported elevated distress without explicit critical red-flag keywords; clarify and offer immediate staff connection.'
      : '',
    humanRequested,
    ambiguousDistress,
  };
}

export function buildEmergencyResponseMessage(
  language: 'en-IN' | 'hi-IN' | 'hi-EN',
  staffOnline: boolean
): string {
  if (language === 'hi-IN' || language === 'hi-EN') {
    if (staffOnline) {
      return (
        'Aapke bataye gaye lakshan urgent ho sakte hain. Main abhi aapki routine booking rok kar aapki call hamare hospital staff ko escalate kar rahi hoon. ' +
        'Kripya line par bane rahein ya turant Emergency Desk (112 / 108) par sampark karein. Yeh system medical salah ya ilaj nahi deta.'
      );
    }
    return (
      'Aapke bataye gaye lakshan urgent ho sakte hain. Is samay live dashboard par staff available nahi ho paaye hain, isliye live handoff complete nahi hua hai. ' +
      'Kripya turant apne nazdeeki Emergency Room jaayein ya Bharat mein 112 / 108 Emergency Ambulance par call karein.'
    );
  }

  if (staffOnline) {
    return (
      'The symptoms you described may require urgent clinical attention. I have paused routine administrative processing and sent an urgent escalation packet to our hospital staff on duty. ' +
      'Please remain available for staff contact, and if symptoms worsen immediately call 112 / 108 or proceed to the nearest Emergency Department. I cannot provide medical diagnosis or treatment advice.'
    );
  }

  return (
    'The symptoms you described may require urgent clinical attention. Live handoff to on-duty reception staff could not be confirmed right now because no online staff member has accepted the queue yet. ' +
    'Please do not wait: proceed immediately to the nearest Emergency Department or call emergency services at 112 or 108.'
  );
}
