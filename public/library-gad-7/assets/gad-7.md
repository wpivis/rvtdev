# GAD-7: Generalized Anxiety Disorder-7

This is a demo of the library `gad-7`.

The Generalized Anxiety Disorder-7 (GAD-7) is a seven-item self-report measure of anxiety symptom severity over the past two weeks. Each item is rated from 0 (not at all) to 3 (nearly every day), giving a total score from 0 to 21. An optional eighth item asks how difficult the problems have made daily functioning and is not scored.

## Reference

R. L. Spitzer, K. Kroenke, J. B. W. Williams, and B. Löwe, “A brief measure for assessing generalized anxiety disorder: The GAD-7,” Archives of Internal Medicine, vol. 166, no. 10, pp. 1092–1097, 2006.

DOI: [10.1001/archinte.166.10.1092](https://dx.doi.org/10.1001/archinte.166.10.1092)

Link: [https://www.phqscreeners.com/](https://www.phqscreeners.com/)

## Available Components

- gad7
- gad7Difficulty
- gad7Item1
- gad7Item2
- gad7Item3
- gad7Item4
- gad7Item5
- gad7Item6
- gad7Item7

## Available Sequences

- gad7ItemByItem

## Additional Description

Scores of 5, 10, and 15 correspond to mild, moderate, and severe anxiety; a total of 10 or more is the most common screening cutoff. The GAD-7 is a screening instrument, not a diagnosis. Use `$gad-7.components.gad7` for the full form on one page, or `$gad-7.sequences.gad7ItemByItem` to present one item per page (useful for think-aloud studies). Stored values are the item scores `0`–`3`. The GAD-7 was developed by Drs. Robert L. Spitzer, Janet B. W. Williams, Kurt Kroenke, and colleagues, with an educational grant from Pfizer Inc.; no permission is required to reproduce, translate, display, or distribute it.
