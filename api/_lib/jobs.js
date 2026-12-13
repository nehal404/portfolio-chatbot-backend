// Job-profile catalog for the mock-interview demo: 24 fields × 3 seniority levels = 72
// profiles, the same shape as the real platform's 72 job descriptions. Written for the
// demo (not taken from any employer). `req` = required skills, `pref` = nice to have.

export const SENIORITY = ['Junior', 'Mid-level', 'Senior'];

export const FIELDS = [
  { id: 'software', title: 'Software Engineer', focus: 'designs, builds and maintains production software', req: ['programming (Python/JS/Java)', 'data structures & algorithms', 'APIs', 'git', 'testing'], pref: ['cloud', 'system design', 'CI/CD'] },
  { id: 'frontend', title: 'Frontend Developer', focus: 'builds fast, accessible web interfaces', req: ['JavaScript/TypeScript', 'HTML & CSS', 'React or similar', 'responsive design', 'web performance'], pref: ['animation', 'accessibility', 'design systems'] },
  { id: 'data_analyst', title: 'Data Analyst', focus: 'turns data into decisions with analysis and dashboards', req: ['SQL', 'Excel', 'Python or R', 'data visualization', 'statistics'], pref: ['Power BI / Tableau', 'data cleaning at scale', 'stakeholder reporting'] },
  { id: 'ml', title: 'Machine Learning Engineer', focus: 'trains, evaluates and ships ML models', req: ['Python', 'PyTorch or TensorFlow', 'model evaluation', 'data pipelines', 'deployment'], pref: ['computer vision', 'MLOps', 'LLMs'] },
  { id: 'ai_automation', title: 'AI Automation Engineer', focus: 'automates business processes with workflows and AI agents', req: ['workflow tools (n8n/Make/Zapier)', 'APIs & webhooks', 'LLM prompting', 'Python or JavaScript', 'process mapping'], pref: ['LangChain / LangGraph', 'RAG', 'document extraction'] },
  { id: 'devops', title: 'DevOps / Cloud Engineer', focus: 'runs reliable infrastructure and delivery pipelines', req: ['Linux', 'Docker', 'CI/CD', 'a major cloud (AWS/Azure/GCP)', 'monitoring'], pref: ['Kubernetes', 'Terraform', 'security hardening'] },
  { id: 'product', title: 'Product Manager', focus: 'decides what to build and why, and gets it shipped', req: ['product discovery', 'prioritization', 'roadmapping', 'stakeholder communication', 'metrics'], pref: ['technical background', 'A/B testing', 'agile delivery'] },
  { id: 'ux', title: 'UI/UX Designer', focus: 'researches users and designs clear interfaces', req: ['user research', 'wireframing & prototyping', 'Figma', 'visual design', 'usability testing'], pref: ['design systems', 'motion', 'accessibility'] },
  { id: 'graphic', title: 'Graphic Designer', focus: 'creates brand and marketing visuals', req: ['Adobe Creative Suite', 'typography', 'layout', 'brand identity', 'print & digital'], pref: ['motion graphics', 'illustration', '3D'] },
  { id: 'marketing', title: 'Digital Marketing Specialist', focus: 'grows an audience and leads through digital channels', req: ['campaign planning', 'social media', 'SEO/SEM', 'analytics', 'copywriting'], pref: ['paid ads', 'email automation', 'content strategy'] },
  { id: 'sales', title: 'Sales Representative', focus: 'finds and closes customers', req: ['prospecting', 'negotiation', 'CRM', 'pipeline management', 'communication'], pref: ['B2B sales', 'account management', 'industry knowledge'] },
  { id: 'bizdev', title: 'Business Development Manager', focus: 'builds partnerships and new revenue lines', req: ['market research', 'partnerships', 'proposal writing', 'negotiation', 'financial basics'], pref: ['startup experience', 'pitching', 'international markets'] },
  { id: 'hr', title: 'HR / Talent Acquisition Specialist', focus: 'hires and supports people', req: ['recruitment', 'interviewing', 'employee relations', 'HR policies', 'communication'], pref: ['ATS tools', 'employer branding', 'HR analytics'] },
  { id: 'finance', title: 'Accountant / Financial Analyst', focus: 'keeps the books accurate and plans the numbers', req: ['accounting principles', 'financial reporting', 'Excel', 'budgeting', 'reconciliation'], pref: ['ERP systems', 'financial modeling', 'audit'] },
  { id: 'banking', title: 'Banking Officer', focus: 'serves clients and manages financial products', req: ['banking products', 'customer service', 'compliance', 'credit basics', 'cash handling'], pref: ['risk assessment', 'sales targets', 'digital banking'] },
  { id: 'consulting', title: 'Management Consultant', focus: 'solves business problems for clients', req: ['problem structuring', 'data analysis', 'presentations', 'client communication', 'research'], pref: ['industry specialization', 'change management', 'financial modeling'] },
  { id: 'nursing', title: 'Registered Nurse', focus: 'delivers safe, compassionate patient care', req: ['patient assessment', 'medication administration', 'clinical documentation', 'infection control', 'teamwork under pressure'], pref: ['ICU / critical care', 'BLS / ACLS', 'patient education'] },
  { id: 'clinical', title: 'Physician / Clinical Specialist', focus: 'diagnoses and treats patients', req: ['clinical diagnosis', 'treatment planning', 'medical documentation', 'patient communication', 'evidence-based practice'], pref: ['specialty training', 'research', 'teaching'] },
  { id: 'biotech', title: 'Biotech / Lab Research Scientist', focus: 'designs experiments and turns results into findings', req: ['lab techniques', 'experimental design', 'data analysis', 'scientific writing', 'lab safety'], pref: ['bioinformatics', 'publications', 'grant writing'] },
  { id: 'engineering', title: 'Mechanical / Electrical Engineer', focus: 'designs and tests physical systems', req: ['engineering design', 'CAD', 'calculations & simulation', 'prototyping', 'technical documentation'], pref: ['embedded systems', 'manufacturing', 'project management'] },
  { id: 'teaching', title: 'Teacher / Instructor', focus: 'helps people learn', req: ['lesson planning', 'classroom management', 'assessment', 'communication', 'subject expertise'], pref: ['e-learning tools', 'curriculum design', 'mentoring'] },
  { id: 'support', title: 'Customer Support Specialist', focus: 'solves customer problems quickly and kindly', req: ['customer communication', 'ticketing systems', 'problem solving', 'product knowledge', 'patience under pressure'], pref: ['SLAs', 'knowledge-base writing', 'multilingual'] },
  { id: 'operations', title: 'Operations / Supply Chain Coordinator', focus: 'keeps processes and goods moving', req: ['process improvement', 'inventory / logistics', 'scheduling', 'Excel', 'vendor coordination'], pref: ['ERP', 'lean / six sigma', 'automation'] },
  { id: 'content', title: 'Content Writer / Communications Specialist', focus: 'writes clear content that people read', req: ['writing & editing', 'storytelling', 'research', 'SEO basics', 'audience awareness'], pref: ['PR', 'video scripts', 'social media'] },
];

export const FIELD_BY_ID = Object.fromEntries(FIELDS.map((f) => [f.id, f]));

/** The catalog as compact text for the model prompt. */
export function catalogText() {
  return FIELDS.map((f) => `${f.id}: ${f.title}, ${f.focus}. Required: ${f.req.join(', ')}. Preferred: ${f.pref.join(', ')}.`).join('\n');
}

/** Weighted-score weights from the real platform. hybrid_similarity (0.07) is batch-relative
 *  there, so it is excluded and its weight redistributed across the other five. */
const RAW_WEIGHTS = { experience: 0.35, skills: 0.25, education: 0.15, domain: 0.1, preferred: 0.08 };
const TOTAL = Object.values(RAW_WEIGHTS).reduce((a, b) => a + b, 0);
export const WEIGHTS = Object.fromEntries(Object.entries(RAW_WEIGHTS).map(([k, v]) => [k, v / TOTAL]));
