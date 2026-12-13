import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildVapiTransientAssistant,
  extractLatestUserUtteranceFromChatMessages,
  extractVapiToolCalls,
  formatOpenAiChatCompletionResponse,
  formatOpenAiSseChunks,
  normalizeToE164,
} from './vapi';

test('normalizeToE164 normalizes Indian 10-digit numbers and rejects invalid strings', () => {
  assert.equal(normalizeToE164('9876543210'), '+919876543210');
  assert.equal(normalizeToE164('09876543210'), '+919876543210');
  assert.equal(normalizeToE164('+91 98765-43210'), '+919876543210');
  assert.equal(normalizeToE164('+14155552671'), '+14155552671');
  assert.equal(normalizeToE164('abc-123'), null);
  assert.equal(normalizeToE164(''), null);
});

test('extractLatestUserUtteranceFromChatMessages gets the final user message cleanly', () => {
  const text = extractLatestUserUtteranceFromChatMessages([
    { role: 'system', content: 'System prompt' },
    { role: 'user', content: 'First question' },
    { role: 'assistant', content: 'First answer' },
    { role: 'user', content: [{ type: 'text', text: 'Need cardiology slot tomorrow' }] },
  ]);
  assert.equal(text, 'Need cardiology slot tomorrow');
});

test('extractVapiToolCalls supports Vapi toolCallList and legacy functionCall formats', () => {
  const fromList = extractVapiToolCalls({
    toolCallList: [
      {
        id: 'call_123',
        function: {
          name: 'check_available_slots',
          arguments: '{"department":"Cardiology"}',
        },
      },
    ],
  });
  assert.equal(fromList.length, 1);
  assert.equal(fromList[0].id, 'call_123');
  assert.equal(fromList[0].name, 'check_available_slots');
  assert.deepEqual(fromList[0].arguments, { department: 'Cardiology' });

  const fromLegacy = extractVapiToolCalls({
    functionCall: {
      name: 'get_queue_status',
      parameters: { department: 'Neurology' },
    },
  });
  assert.equal(fromLegacy.length, 1);
  assert.equal(fromLegacy[0].name, 'get_queue_status');
});

test('OpenAI-compatible SSE formatter ends with stop frame and [DONE]', () => {
  const frames = formatOpenAiSseChunks('Namaste, your slot is confirmed.');
  assert.ok(frames.length >= 3);
  assert.ok(frames[0].startsWith('data: {'));
  assert.equal(frames[frames.length - 1], 'data: [DONE]\n\n');

  const jsonRes = formatOpenAiChatCompletionResponse('Confirmed');
  assert.equal(jsonRes.choices[0].message.content, 'Confirmed');
});

test('buildVapiTransientAssistant points model url and serverUrl to VISOR-X endpoints', () => {
  const assistant = buildVapiTransientAssistant({
    hospitalName: 'Aarya Multi-Specialty Hospital',
    greeting: 'Namaste!',
    serverUrl: 'https://example.run.app/api/telephony/vapi/webhook',
    customLlmBaseUrl: 'https://example.run.app/api/telephony/vapi',
  });
  assert.equal(assistant.serverUrl, 'https://example.run.app/api/telephony/vapi/webhook');
  assert.equal(assistant.model.provider, 'custom-llm');
  assert.equal(assistant.model.url, 'https://example.run.app/api/telephony/vapi');
});
