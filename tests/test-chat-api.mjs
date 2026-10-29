const questions = [
  'Someone is bleeding and injured. How can I help?',
  'What if someone is trapped under a collapsed building?',
  'There is water entering my house. What should I do now?',
  'The cyclone is getting closer. Where should we go?',
  'What should I do during a landslide or slope collapse?',
  'Which hospital is closest to Mudaliarpet?',
  'How do I make drinking water safe during floods?',
  'What emergency number should I call?',
  'How can we help children and older people in an emergency?'
];

async function testAll() {
  for (const q of questions) {
    const res = await fetch('http://127.0.0.1:5173/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: q, location: { name: 'Mudaliarpet', lon: 79.8058, lat: 11.9178 } })
    });
    const data = await res.json();
    console.log(`\n========================================`);
    console.log(`Q: "${q}"`);
    console.log(`HTTP ${res.status} | Mode: ${data.aiModelStatus?.mode} | Citations: ${data.citations?.length}`);
    console.log(`Top Source: ${data.citations?.[0]?.title || 'None'}`);
    console.log(`First 150 chars: ${data.answer?.slice(0, 150).replace(/\n/g, ' ')}...`);
  }
}

testAll().catch(console.error);
