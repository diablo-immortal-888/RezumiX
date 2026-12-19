import { UserProfile } from '../types/career';

export const HERO_STUDIO_IMAGE = '/src/assets/images/hero_career_studio_1797153617358.jpg';

export const SAMPLE_PROFILES: Array<{ label: string; data: Partial<UserProfile> }> = [
  {
    label: 'Fresh CS Graduate',
    data: {
      currentRole: 'Recent Computer Science Graduate',
      educationBackground: 'B.S. in Computer Science (2026)',
      yearsExperience: 1,
      existingSkills: ['Python', 'SQL', 'Data Structures', 'Git', 'REST APIs', 'Technical Writing'],
      interests: ['Applied AI', 'Developer Tools', 'Data Engineering'],
      careerGoals: 'Transition from academic coursework and a summer internship into an Applied AI or Data Engineering role with strong engineering standards.',
      targetRole: 'Applied AI Engineer',
      weeklyHoursAvailable: 14,
    },
  },
  {
    label: 'Marketing Ops to Product',
    data: {
      currentRole: 'Senior Marketing Operations Specialist',
      educationBackground: 'B.A. in Economics',
      yearsExperience: 5,
      existingSkills: ['Lifecycle Analytics', 'SQL Reporting', 'A/B Testing', 'Stakeholder Alignment', 'CRM Automation', 'Project Management'],
      interests: ['Product Management', 'Growth Strategy', 'B2B SaaS'],
      careerGoals: 'Move out of campaign execution into owning core user onboarding and retention product roadmaps at a B2B SaaS company.',
      targetRole: 'Growth Product Manager',
      weeklyHoursAvailable: 8,
    },
  },
  {
    label: 'Educator to UX Research',
    data: {
      currentRole: 'High School Curriculum Lead',
      educationBackground: 'M.Ed. in Instructional Design',
      yearsExperience: 6,
      existingSkills: ['Qualitative Interviews', 'Curriculum Design', 'Workshop Facilitation', 'Survey Analysis', 'Synthesis & Reporting'],
      interests: ['User Experience Research', 'EdTech', 'Service Design'],
      careerGoals: 'Translate 6 years of classroom observation, learner interviews, and curriculum testing into an Enterprise UX Researcher role.',
      targetRole: 'UX Researcher',
      weeklyHoursAvailable: 10,
    },
  },
];

export const SAMPLE_RESUME_EXCERPT = `SENIOR MARKETING OPERATIONS SPECIALIST | 2022–Present
- Managed HubSpot and Salesforce lifecycle campaigns across 140k monthly active leads and coordinated weekly reporting with sales leadership.
- Built SQL cohorts to track trial-to-paid conversion rates and presented quarterly funnel bottlenecks to cross-functional stakeholders.
- Ran 18 email and landing page A/B tests, lifting trial activation by 11% over two quarters.
- Coordinated with engineering and design teams to fix broken lead-routing webhooks and document attribution workflows.`;
