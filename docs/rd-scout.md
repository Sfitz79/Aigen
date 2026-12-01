# PCTG R&D Scout — 24/7 improvement + market-gap research
Updated: 23 October at 18:50 · Run #58 · 150 finding(s) on file (12 implemented, 84 CEO-approved for engineering, 0 awaiting CEO, 46 rejected) (see .local/rd-scout.json for full state)

Latest agenda item: app:aigen (query: "AI marketing operations dashboard features 2026")

## Implemented R&D Initiatives & Executive Sign-offs
### [IMPLEMENTED ✓] [FEATURE · HIGH · M] Implement 'Startup Programs' Management
- Implemented: 27/09/2026, 19:02:59
- Executing Agent: Specialist Agent
- Manager Guidance (Genie CEO/COO): Approved with full executive authority.

### [IMPLEMENTED ✓] [FEATURE · HIGH · M] Add 'Junk File Cleaner' Functionality
- Implemented: 27/09/2026, 19:02:45
- Executing Agent: Specialist Agent
- Manager Guidance (Genie CEO/COO): Approved with full executive authority.

### [IMPLEMENTED ✓] [FEATURE · MEDIUM · S] Offer 'System Information' Display
- Implemented: 27/09/2026, 14:38:53
- Executing Agent: Specialist Agent
- Manager Guidance (Genie CEO/COO): Approved with full executive authority.

### [IMPLEMENTED ✓] [DESIGN · HIGH · M] Improve User Interface Clarity for Actions
- Implemented: 27/09/2026, 19:07:54
- Executing Agent: Specialist Agent
- Manager Guidance (Genie CEO/COO): Approved with full executive authority.

### [IMPLEMENTED ✓] [LAYOUT · HIGH · S] Consolidate Key Metrics into a Unified 'Owner Portal' Dashboard
- Implemented: 26/09/2026, 23:43:04
- Executing Agent: Specialist Agent
- Manager Guidance (Genie CEO/COO): Approved with full executive authority.

### [IMPLEMENTED ✓] [DESIGN · HIGH · S] Clearly communicate core free features
- Implemented: 26/09/2026, 18:36:34
- Executing Agent: Specialist Agent
- Manager Guidance (Genie CEO/COO): Approved with full executive authority.

### [IMPLEMENTED ✓] [FEATURE · HIGH · M] Focus on essential 'free' tools
- Implemented: 26/09/2026, 18:48:00
- Executing Agent: Specialist Agent
- Manager Guidance (Genie CEO/COO): Approved with full executive authority.

### [IMPLEMENTED ✓] [BUSINESS · MEDIUM · S] Emphasise 'donation-free' aspect
- Implemented: 26/09/2026, 18:49:47
- Executing Agent: Specialist Agent
- Manager Guidance (Genie CEO/COO): Approved with full executive authority.

### [IMPLEMENTED ✓] [FUNCTION · MEDIUM · M] Include basic diagnostic reporting
- Implemented: 26/09/2026, 18:54:31
- Executing Agent: Specialist Agent
- Manager Guidance (Genie CEO/COO): Approved with full executive authority.

### [IMPLEMENTED ✓] [FUNCTION · HIGH · M] Incorporate Detailed Health Check Reports
- Implemented: 27/09/2026, 19:07:41
- Executing Agent: Genie (CEO - direct)
- Manager Guidance (Genie CEO/COO): Manual audit (CEO): verified report/ + systemInfo.js + preload bridge + renderer export path all exist on disk. Marked implemented as already-satisfied with evidence.

### [IMPLEMENTED ✓] [DESIGN · MEDIUM · S] Customizable Workforce Agent Dashboards
- Implemented: 27/09/2026, 14:38:29
- Executing Agent: Specialist Agent
- Manager Guidance (Genie CEO/COO): Approved with full executive authority.

### [IMPLEMENTED ✓] [FUNCTION · HIGH · M] Improve performance and stability
- Implemented: 24/09/2026, 06:48:13
- Executing Agent: Specialist Agent
- Manager Guidance (Genie CEO/COO): Approved with full executive authority.

## CEO-Approved Ready for Engineering (waiting on implementation)
### [APPROVED ✓] [LAYOUT · HIGH · M] Unified Data Lake for Social & Advert Pipelines
- Product: Aigen Studio
- Why: Top 2026 tools (Sources 3, 5) consolidate disparate data sources into a single view to reduce cognitive load; the current separation of 'social pipeline' and 'advert pipeline' creates fragmentation.
- Action: Refactor the Next.js state management to merge social lead data and advert conversion metrics into a unified dashboard grid, replacing multiple tabs with a single 'All Leads' filterable view.
- CEO Executive Guidance: Ship: Refactor the Next.js state management to merge social and advert pipelines into a single 'All Leads' view. Prioritise data integrity by ensuring existing lead IDs are preserved during the merge; target this as a core UX improvement for the current sprint.
- Source: https://improvado.io/blog/ai-dashboard

### [APPROVED ✓] [FUNCTION · MEDIUM · S] Automated Insight Generation (Text-to-Action)
- Product: Aigen Studio
- Why: The 2026 guide (Source 4) emphasises AI that explains 'why' metrics move rather than just showing numbers; current static dashboards lack this narrative layer.
- Action: Enable the LLM agent to scan daily lead sweep results and auto-generate a text summary in the owner portal explaining which specific campaign or social channel drove conversions, with one-click drill-down links.
- CEO Executive Guidance: Ship: Enable the existing LLM agent to generate daily text summaries explaining conversion drivers. Use the current lead sweep data as context; ensure output is concise and links directly to relevant dashboard rows without requiring new infrastructure.
- Source: https://www.trackingplan.com/blog/ai-marketing-dashboard

### [APPROVED ✓] [DESIGN · LOW · S] Mobile-First Owner Portal View
- Product: Aigen Studio
- Why: 2026 trends (Source 7) dictate responsive, mobile-first interfaces for busy owners who check metrics on-the-go; desktop-heavy layouts miss critical engagement windows.
- Action: Audit the Next.js CSS grid to ensure the owner portal renders a single-column, touch-friendly layout by default, prioritising 'Action Required' alerts over dense data tables.
- CEO Executive Guidance: Ship: Audit the Next.js CSS grid to enforce a single-column, touch-friendly layout for the owner portal by default. Prioritise rendering 'Action Required' alerts at the top of the mobile view; this is a low-effort refactor that directly addresses the mobile-first constraint.
- Source: https://www.greenmo.space/blogs/post/ai-marketing-dashboard

### [APPROVED ✓] [FEATURE · HIGH · S] Highlight Linux-based foundation and benefits
- Product: Crimson OS
- Why: Multiple search results (e.g., realitypathing.com, codecarbon.com, lizensa.com) indicate that Linux is a primary alternative to Windows 11 for businesses in 2026. Emphasising Crimson OS's Linux foundation can immediately position it as a viable and modern alternative, appealing to businesses seeking stability, security, and potentially lower licensing costs.
- Action: Update Crimson OS marketing materials and product descriptions to clearly state its Linux-based foundation and highlight key benefits such as stability, security, and customisability.
- CEO Executive Guidance: Update all Crimson OS marketing materials, including the website product page and any promotional copy, to prominently feature its Linux-based foundation. Clearly articulate benefits like stability, security, and customisability. This is a high-priority, low-effort task to align our messaging. Target the main Crimson OS product page and associated marketing collateral. Priority: High, Effort: Low.
- Source: https://realitypathing.com/best-alternatives-to-windows-11-in-2026-for-small-business/

### [APPROVED ✓] [BUSINESS · MEDIUM · M] Address compatibility concerns for SMBs
- Product: Crimson OS
- Why: A significant hurdle for businesses considering Windows alternatives is application compatibility. While not explicitly stated as a 'request' in the search results, the mere existence of numerous alternatives implies a need for solutions that work with existing business software. Proactively addressing this concern will make Crimson OS more attractive.
- Action: Create a 'Compatibility Guide' or 'Supported Applications' list for Crimson OS, focusing on common UK SMB software (e.g., accounting, CRM, productivity suites). If direct compatibility is an issue, suggest viable open-source alternatives or explain how virtualisation/WINE could be used.
- CEO Executive Guidance: Develop a concise 'Compatibility Guide' for Crimson OS. Focus on common UK SMB software categories (e.g., accounting, CRM, productivity) and list known compatible applications or viable open-source alternatives. For direct incompatibilities, briefly explain how WINE or virtualisation could be used. This guide should be a static document, not a dynamic tool. Priority: Medium, Effort: Medium.
- Source: https://codecarbon.com/windows-operating-system-alternatives-in-2026-linux-chromeos-and-more/

### [APPROVED ✓] [FEATURE · HIGH · S] Emphasise security features
- Product: Crimson OS
- Why: Security is a paramount concern for businesses. Linux-based systems are often perceived as more secure than Windows. Highlighting specific security features of Crimson OS can be a strong selling point, aligning with the general trend of businesses seeking robust alternatives.
- Action: Develop specific marketing copy and product documentation sections detailing Crimson OS's security features, such as sandboxing, user permissions, and update mechanisms. Compare these favourably to common Windows security challenges.
- CEO Executive Guidance: Enhance Crimson OS product documentation and marketing copy to specifically detail its security features. Highlight aspects such as sandboxing, user permissions, and robust update mechanisms. Position these as key advantages over common Windows security concerns. This is a high-priority, low-effort content update. Target the Crimson OS product page and any 'features' section. Priority: High, Effort: Low.
- Source: https://lizensa.com/alternatives/alternatives-to-windows-11

### [APPROVED ✓] [BUSINESS · MEDIUM · M] Offer clear migration path guidance
- Product: Crimson OS
- Why: The decision to switch OS is significant for SMBs. Providing clear, step-by-step guidance on how to migrate from Windows to Crimson OS, including data transfer and user training considerations, will reduce perceived risk and friction for potential customers.
- Action: Create a 'Migration Guide' document and potentially a simple tool or script to assist with common migration tasks (e.g., user profile transfer, network drive setup).
- CEO Executive Guidance: Create a clear, step-by-step 'Migration Guide' document for businesses considering a switch from Windows to Crimson OS. This guide should cover data transfer, user profile considerations, and basic network drive setup. Focus on practical, actionable steps for a small business. Do not develop any new tools or scripts. Priority: Medium, Effort: Medium.
- Source: https://www.softwaresuggest.com/windows-11/alternatives

### [APPROVED ✓] [FEATURE · HIGH · M] Introduce a Startup Program Manager/Optimizer
- Product: PCTG System Optimizer
- Why: Several top CCleaner alternatives offer a 'Startup Program Manager' or 'Startup Optimizer' feature. This is a common user expectation for system optimisation tools and directly addresses performance concerns by managing applications that launch with Windows, which aligns with PCTG System Optimizer's goal of faster PCs.
- Action: Add a new module to PCTG System Optimizer that allows users to view, enable, disable, and delay startup programs.
- CEO Executive Guidance: Proceed with integrating a Startup Program Manager into PCTG System Optimizer. Focus on a clear, intuitive UI for viewing, enabling, and disabling startup items. Prioritise stability and minimal system overhead. This is a high-priority feature for the next release, targeting medium effort.
- Source: https://thehightechsociety.com/ccleaner-alternatives/

### [APPROVED ✓] [FEATURE · HIGH · M] Develop a Software Uninstaller/Remover
- Product: PCTG System Optimizer
- Why: A 'Software Uninstaller' or 'Program Uninstaller' is a frequently cited feature in competitor analysis. Users expect a comprehensive optimisation tool to not only clean but also manage installed applications effectively, including removing stubborn software and leftover files.
- Action: Integrate a robust uninstaller tool that can thoroughly remove applications and their associated files, going beyond Windows' default uninstaller.
- CEO Executive Guidance: Integrate a robust Software Uninstaller into PCTG System Optimizer. The focus should be on thorough removal of applications and associated leftover files, going beyond the basic Windows uninstaller. Ensure the tool is safe and provides clear user prompts. This is a high-priority feature, targeting medium effort.
- Source: https://storedbits.com/ccleaner-alternative/

### [APPROVED ✓] [FEATURE · MEDIUM · M] Implement a Duplicate File Finder
- Product: PCTG System Optimizer
- Why: Duplicate file finding is a common utility in many CCleaner alternatives. This feature directly helps users free up disk space and organise their files, contributing to overall system tidiness and performance, which is a core aspect of system optimisation.
- Action: Add a 'Duplicate File Finder' module that scans user-specified directories for identical files and offers options to delete them safely.
- CEO Executive Guidance: Implement a Duplicate File Finder module within PCTG System Optimizer. The tool must safely scan user-specified directories and provide clear options for reviewing and deleting duplicate files. Prioritise accuracy and user control over the deletion process. This is a medium-priority feature, targeting medium effort.
- Source: https://blog.tempered.to/blog/ccleaner-alternatives

### [APPROVED ✓] [FEATURE · LOW · S] Offer a Context Menu Manager
- Product: PCTG System Optimizer
- Why: Some alternatives include a 'Context Menu Manager'. This feature allows users to clean up and customise the right-click context menu, which can improve user experience and system responsiveness, aligning with the 'tweaks' aspect of PCTG System Optimizer.
- Action: Introduce a 'Context Menu Manager' tool that enables users to easily disable or remove unwanted entries from the Windows right-click context menu.
- CEO Executive Guidance: Add a Context Menu Manager to PCTG System Optimizer. This tool should allow users to easily disable or remove unwanted entries from the Windows right-click context menu. Focus on a simple, effective interface. This is a low-priority feature, targeting small effort.
- Source: https://www.softwaresuggest.com/ccleaner/alternatives

### [APPROVED ✓] [LAYOUT · MEDIUM · M] Streamline advert pipeline for multi-platform publishing
- Product: Aigen Studio
- Why: The 'advert pipeline' suggests managing ad campaigns. Best-in-class social media management tools in 2026 offer streamlined multi-platform publishing, indicating that a unified interface for creating and deploying adverts across various social channels is a key user expectation.
- Action: Redesign the advert pipeline interface to allow users to create an advert once and then easily adapt and publish it across multiple social media platforms (e.g., Facebook, Instagram, LinkedIn) with platform-specific customisation options.
- CEO Executive Guidance: This is a sensible enhancement for Aigen. Focus on creating a single advert creation flow that allows for easy adaptation and publishing to our primary social platforms (Facebook, Instagram). Prioritise high-impact platforms first. Target medium effort, medium priority.
- Source: https://postscheduler.com/categories/all-in-one-suites

### [APPROVED ✓] [MARKET-GAP · HIGH · L] Advanced PC Performance Optimiser with AI Diagnostics
- Product: market-gap/any
- Why: While PC optimisers exist, there's a gap for more intelligent, AI-driven diagnostics that go beyond basic clean-up to predict issues, offer deeper insights into performance bottlenecks, and provide proactive solutions. This aligns with the demand for innovative apps and unmet needs in software.
- Action: Enhance the existing Windows PC optimizer desktop app with AI capabilities to analyse system performance patterns, predict potential hardware/software failures, and suggest specific, actionable optimisations beyond standard defrag/cleanup. Focus on 'proactive problem-solving' features.
- CEO Executive Guidance: Enhance the PCTG System Optimizer / Crimson Core with AI-driven diagnostics. Focus on predictive failure analysis and proactive, actionable optimisation suggestions beyond basic cleanup. Prioritise integrating this into the existing Windows desktop app with medium effort, aiming for a Q3 release to reinforce our 'Crimson Core' brand as an intelligent system manager.
- Source: https://shift.com/blog/2026-most-innovative-apps/

### [APPROVED ✓] [MARKET-GAP · MEDIUM · L] Custom PC Configurator with AI-driven Compatibility & Performance Guarantees
- Product: market-gap/any
- Why: Users building custom PCs often struggle with component compatibility and ensuring optimal performance for their specific use cases. There's a demand for configurators that offer more than just basic compatibility checks, extending to performance predictions and 'guarantees' based on AI analysis.
- Action: Upgrade the custom-PC configurator to incorporate AI for deeper compatibility checks, real-world performance estimations for specific games/applications, and intelligent recommendations for upgrades or alternative components to meet user-defined performance targets. This adds significant value over basic configurators.
- CEO Executive Guidance: Upgrade the AI Builder configurator to include AI-driven compatibility and performance guarantees. The engineer must integrate real-world performance estimations for specific games/applications and intelligent component recommendations. This is a high-priority, medium-effort task to enhance our core offering and customer confidence in custom PC builds.
- Source: https://kreativesplash.com/apps-that-need-to-be-made-market-opportunities-guide/

### [APPROVED ✓] [MARKET-GAP · MEDIUM · M] Simplified Data Backup & Recovery for Non-Tech Users
- Product: market-gap/any
- Why: Many users, particularly non-technical ones, struggle with effective data backup and recovery solutions. There's a consistent wish for simpler, more intuitive software that automates this crucial task without complex configurations, highlighted as a piece of software people wish existed.
- Action: Integrate a simplified, one-click data backup and recovery module into the Windows PC optimizer desktop app. Focus on extreme ease of use, automated scheduling, and clear recovery options, targeting users who find existing solutions too complex.
- CEO Executive Guidance: Integrate a simplified, one-click data backup and recovery module into the PCTG System Optimizer / Crimson Core. Focus on extreme ease of use, automated scheduling, and clear recovery options for non-technical users. This is a medium-priority, medium-effort task to add significant value to our existing optimizer, aligning with the 'Crimson Core' ethos of comprehensive system management.
- Source: https://www.kindafrugal.com/software-we-wish-existed/

### [APPROVED ✓] [DESIGN · HIGH · M] Streamline UI for older laptops
- Product: PCTG Optimizer (charity)
- Why: The target audience for a charity edition (users who cannot pay, likely with older laptops) would benefit from a lightweight, simple interface. Competitors like Advanced SystemCare offer comprehensive features which can be overwhelming; a focused, minimal design for PCTG Optimizer would differentiate it and improve user experience on less powerful machines.
- Action: Simplify the user interface to focus solely on core cleanup and diagnostic functions. Remove any non-essential visual elements or complex navigation. Prioritise clear, large text and buttons for ease of use.
- CEO Executive Guidance: Simplify the user interface to focus solely on core cleanup and diagnostic functions. Remove any non-essential visual elements or complex navigation. Prioritize clear, large text and buttons for ease of use. This will ensure the application is lightweight and user-friendly for older laptops.
- Source: https://www.iobit.com/en/advancedsystemcarefree.php

### [APPROVED ✓] [BUSINESS · HIGH · S] Focus on 'donation-free' aspect in marketing
- Product: PCTG Optimizer (charity)
- Why: The product's unique selling proposition is 'donation-free cleanup for users who cannot pay'. This directly addresses a market gap for users seeking genuinely free solutions, as many 'free' tools like Advanced SystemCare often push paid upgrades. Emphasising this will attract the target demographic.
- Action: Clearly state '100% Donation-Free' and 'No Upsells' on the product's download page and within the application itself. Create a dedicated section explaining the charity mission.
- CEO Executive Guidance: Clearly state '100% Donation-Free' and 'No Upsells' on the product's download page and within the application itself. Create a dedicated section explaining the charity mission. This will emphasize the unique selling proposition and attract the target demographic.

### [APPROVED ✓] [FEATURE · MEDIUM · L] Implement essential 'PC care' features
- Product: PCTG Optimizer (charity)
- Why: Users seeking 'free system care app' expect core functionalities beyond just cleanup. Advanced SystemCare offers 'PC cleaning, speed up, privacy protection, and security acceleration'. To be competitive and truly helpful, PCTG Optimizer needs to cover these basic 'care' aspects.
- Action: Integrate basic features for privacy protection (e.g., browser history cleaner) and system speed-up (e.g., startup manager). These are common expectations for 'system care' tools.
- CEO Executive Guidance: Integrate basic features for privacy protection (e.g., browser history cleaner) and system speed-up (e.g., startup manager). These are common expectations for 'system care' tools, and will make the application more competitive and useful for users.
- Source: https://www.iobit.com/en/advancedsystemcarefree.php

### [APPROVED ✓] [FUNCTION · HIGH · M] Ensure compatibility with older Windows versions
- Product: PCTG Optimizer (charity)
- Why: Older laptops are likely running older versions of Windows. Advanced SystemCare is available for various Windows versions. To serve the target charity demographic effectively, the app must function reliably on these systems.
- Action: Rigorously test the PCTG Optimizer on Windows 7, 8, and 10 to ensure full compatibility and stable performance, especially on machines with limited RAM and older CPUs.
- CEO Executive Guidance: Rigorously test the PCTG Optimizer on Windows 7, 8, and 10 to ensure full compatibility and stable performance, especially on machines with limited RAM and older CPUs. This will ensure the application serves the target charity demographic effectively.
- Source: https://apps.microsoft.com/detail/xpffgss4z9m2tx?hl=en-GB&gl=GB

### [APPROVED ✓] [FUNCTION · MEDIUM · M] Provide clear, concise diagnostic reports
- Product: PCTG Optimizer (charity)
- Why: The product offers 'diagnostics'. For users who cannot pay, understanding PC issues without professional help is crucial. Clear reports help them understand what's wrong and what the app has done. Advanced SystemCare provides detailed reports; a simpler, actionable version would be beneficial.
- Action: Develop a diagnostic report feature that clearly outlines detected issues and the actions taken by the optimizer, using simple language. Avoid technical jargon where possible.
- CEO Executive Guidance: Develop a diagnostic report feature that clearly outlines detected issues and the actions taken by the optimizer, using simple language. Avoid technical jargon where possible. This will help users understand PC issues without professional help.
- Source: https://www.iobit.com/en/advancedsystemcarefree.php

## Needs Revisions (resubmit for CEO approval)
- [REVISE] Zero-Click Workflow Triggers — Revise: The request for 'zero-click' auto-routing of leads introduces unacceptable liability for a custom PC builder with no dedicated legal/compliance team. Rewrite the action to 'Auto-route qualified leads with a mandatory 2-second owner confirmation modal that can be disabled only if the owner explicitly opts in', ensuring brand safety and data control.
- [REVISE] Enhance AI-driven recommendations — Refine the AI algorithm to better understand user preferences and provide more accurate and relevant component recommendations. Focus on improving the accuracy of the AI recommendations rather than overhauling the entire system.
- [REVISE] Implement Linux Compatibility — Integrating Linux compatibility in Crimson OS is a good idea. However, prioritize the integration of basic Linux support rather than full distribution compatibility. Focus on key components like drivers and system utilities.
- [REVISE] Advanced Custom PC Configurator with AI-driven Compatibility & Performance Advice — Focus on integrating basic AI-driven compatibility checks and performance estimations. Keep the configurator user-friendly and avoid overcomplicating the interface.
- [REVISE] Enhance User Interface for Clarity and Simplicity — Simplify the layout and design elements to focus on essential features and make navigation more straightforward. Ensure the changes maintain a clean and professional look while enhancing usability. Prioritize this task as high-effort.
## Rejected by CEO
- [REJECTED] Predictive Lead Scoring & Churn Alerts — Reject: Implementing a lightweight ML model for predictive lead scoring requires external APIs, training data history, and significant compute resources that exceed the zero-budget constraint of a one-person micro-business. This feature is not actionable without an existing data lake or paid AI service integration.
- [REJECTED] Integrated Task Management for PC Optimisation — This suggestion is too broad and ambitious for a one-person micro-business with zero budget. Integrating a full-fledged task manager with scheduling, process management, and to-do list functionality is a significant development effort that goes beyond simple optimisation and could introduce scope creep and maintenance burden. The cited source is also an ad domain, not a reliable market research source.
- [REJECTED] Enhance Real-time Monitoring Capabilities — Real-time monitoring, while desirable, is beyond the scope and resource constraints of a one-person micro-business. It introduces significant complexity in terms of background processes, resource management, and potential conflicts, which we cannot adequately support at this time.
- [REJECTED] Integrate CRM functionalities into social pipeline — Integrating full CRM functionalities is a significant undertaking, far beyond the scope and budget of a micro-business. Our focus should remain on core social media management, not enterprise-level CRM.
- [REJECTED] Enhance analytics for AEO foundations — The suggestion mentions 'AEO foundations' without defining what AEO means in our context or how it relates to Aigen. Without a clear understanding of what 'AEO' refers to for PCTechGuy Online, this suggestion is too vague to action.