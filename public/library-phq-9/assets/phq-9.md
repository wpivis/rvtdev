# PHQ-9: Patient Health Questionnaire-9

This is a demo of the library `phq-9`.

The Patient Health Questionnaire-9 (PHQ-9) is a nine-item self-report measure of depression severity over the past two weeks, based on the nine DSM-IV criteria for major depressive disorder. Each item is rated from 0 (not at all) to 3 (nearly every day), giving a total score from 0 to 27. An optional tenth item asks how difficult the problems have made daily functioning and is not scored.

## Reference

K. Kroenke, R. L. Spitzer, and J. B. W. Williams, “The PHQ-9: Validity of a brief depression severity measure,” Journal of General Internal Medicine, vol. 16, no. 9, pp. 606–613, 2001.

DOI: [10.1046/j.1525-1497.2001.016009606.x](https://dx.doi.org/10.1046/j.1525-1497.2001.016009606.x)

Link: [https://www.phqscreeners.com/](https://www.phqscreeners.com/)

## Available Components

- phq9
- phq9Difficulty
- phq9Item1
- phq9Item2
- phq9Item3
- phq9Item4
- phq9Item5
- phq9Item6
- phq9Item7
- phq9Item8
- phq9Item9

## Available Sequences

- phq9ItemByItem

## Additional Description

Scores of 5, 10, 15, and 20 correspond to mild, moderate, moderately severe, and severe depression; a total of 10 or more is the most common screening cutoff. The PHQ-9 is a screening instrument, not a diagnosis. **Item 9 asks about thoughts of death or self-harm.** Any study that administers it should have an approved plan for responding to a non-zero answer, such as showing crisis resources. Use `$phq-9.components.phq9` for the full form on one page, or `$phq-9.sequences.phq9ItemByItem` to present one item per page (useful for think-aloud studies). Stored values are the item scores `0`–`3`. The PHQ-9 was developed by Drs. Robert L. Spitzer, Janet B. W. Williams, Kurt Kroenke, and colleagues, with an educational grant from Pfizer Inc.; no permission is required to reproduce, translate, display, or distribute it.
