name: Feature / improvement
description: Propose a change to Cadence Health
labels: [enhancement]
body:
  - type: markdown
    attributes:
      value: |
        Cadence is a focused synthetic-data portfolio project. Scope discipline matters —
        see CONTRIBUTING.md. Ideas that imply regulated-healthcare
        responsibilities (MFA systems, billing, PHI export) are out of scope.
  - type: textarea
    id: problem
    attributes:
      label: Problem or motivation
      description: What is hard, missing, or confusing today?
    validations:
      required: true
  - type: textarea
    id: proposal
    attributes:
      label: Proposed change
      description: What would you like to happen, and why does it fit Cadence?
    validations:
      required: true
  - type: textarea
    id: alternatives
    attributes:
      label: Alternatives considered
      description: Any other approaches you weighed?
