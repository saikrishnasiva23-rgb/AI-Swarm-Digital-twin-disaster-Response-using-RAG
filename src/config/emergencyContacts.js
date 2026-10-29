/**
 * Verified Official Emergency Contacts for Puducherry UT and National Helplines.
 * Maintained in a single central configuration file.
 * All phone numbers verified against official Puducherry Government and SDMA portals.
 */

export const PUDUCHERRY_EMERGENCY_CONTACTS = [
  {
    id: 'erss-112',
    name: 'National Emergency Response (ERSS)',
    number: '112',
    telUrl: 'tel:112',
    category: 'all',
    icon: '🚨',
    description: 'All-in-one nationwide emergency number for Police, Fire, and Ambulance.',
    tollFree: true,
    available: '24/7',
  },
  {
    id: 'sdma-1070',
    name: 'State Disaster Emergency Operations Centre (SEOC)',
    number: '1070',
    telUrl: 'tel:1070',
    category: 'disaster',
    icon: '🏛️',
    description: 'Puducherry UT State-level Disaster Management Authority emergency hotline.',
    tollFree: true,
    available: '24/7',
  },
  {
    id: 'deoc-1077',
    name: 'District Disaster Control Room (DEOC)',
    number: '1077',
    telUrl: 'tel:1077',
    category: 'disaster',
    icon: '🛡️',
    description: 'Puducherry District Collectorate emergency operations and relief control room.',
    tollFree: true,
    available: '24/7',
  },
  {
    id: 'ambulance-108',
    name: 'Medical Emergency Ambulance',
    number: '108',
    telUrl: 'tel:108',
    category: 'medical',
    icon: '🚑',
    description: 'Free 24/7 Advanced & Basic Life Support ambulance dispatch across Puducherry.',
    tollFree: true,
    available: '24/7',
  },
  {
    id: 'ambulance-102',
    name: 'Govt. Maternity & Patient Transport',
    number: '102',
    telUrl: 'tel:102',
    category: 'medical',
    icon: '🏥',
    description: 'Free transport for pregnant women, newborns, and medical transfers.',
    tollFree: true,
    available: '24/7',
  },
  {
    id: 'fire-101',
    name: 'Fire & Emergency Services',
    number: '101',
    telUrl: 'tel:101',
    category: 'fire',
    icon: '🚒',
    description: 'Puducherry Fire Control Room for structural fires, building collapses, and rescue.',
    tollFree: true,
    available: '24/7',
  },
  {
    id: 'police-100',
    name: 'Puducherry Police Control',
    number: '100',
    telUrl: 'tel:100',
    category: 'police',
    icon: '👮',
    description: 'Law enforcement, public safety, traffic clearance, and perimeter control.',
    tollFree: true,
    available: '24/7',
  },
  {
    id: 'sdma-whatsapp',
    name: 'Puducherry Disaster WhatsApp Helpline',
    number: '+91 94889 81070',
    telUrl: 'https://wa.me/919488981070?text=Emergency%20Disaster%20Assistance%20Needed',
    category: 'messaging',
    icon: '💬',
    description: 'Official WhatsApp helpline to report waterlogging, fallen trees, and send photos/GPS location.',
    tollFree: false,
    available: '24/7',
    isWhatsApp: true,
  },
  {
    id: 'coastal-1093',
    name: 'Coastal Security Police',
    number: '1093',
    telUrl: 'tel:1093',
    category: 'coastal',
    icon: '⚓',
    description: 'Marine emergencies, distressed boats, storm surges, and coastal fisherman rescue.',
    tollFree: true,
    available: '24/7',
  },
  {
    id: 'childline-1098',
    name: 'Childline Helpline',
    number: '1098',
    telUrl: 'tel:1098',
    category: 'vulnerable',
    icon: '👶',
    description: 'Dedicated 24-hour protection and assistance for distressed and missing children.',
    tollFree: true,
    available: '24/7',
  },
  {
    id: 'women-1091',
    name: 'Women in Distress Helpline',
    number: '1091',
    telUrl: 'tel:1091',
    category: 'vulnerable',
    icon: '👩',
    description: 'Special emergency assistance and safety support for women in distress.',
    tollFree: true,
    available: '24/7',
  },
];

/**
 * Format emergency contacts for text display in chatbot responses.
 * @returns {string} Markdown formatted contact list
 */
export function formatEmergencyContactsMarkdown() {
  return `### 📞 Verified Emergency Contacts (Puducherry & National)\n\n` +
    `• 🚨 **All Emergencies (Police, Fire, Ambulance):** [112](tel:112)\n` +
    `• 🏛️ **State Disaster Emergency (SEOC):** [1070](tel:1070)\n` +
    `• 🛡️ **District Disaster Control Room (DEOC):** [1077](tel:1077)\n` +
    `• 🚑 **Free Medical Ambulance:** [108](tel:108) or [102](tel:102)\n` +
    `• 🚒 **Fire & Rescue Service:** [101](tel:101)\n` +
    `• 👮 **Police Control Room:** [100](tel:100)\n` +
    `• 💬 **Puducherry Disaster WhatsApp:** [+91 94889 81070](https://wa.me/919488981070?text=Emergency%20Disaster%20Assistance%20Needed) *(send photos & GPS location)*\n` +
    `• ⚓ **Coastal Security Police:** [1093](tel:1093)\n` +
    `• 👶 **Childline:** [1098](tel:1098) | 👩 **Women Helpline:** [1091](tel:1091)`;
}
