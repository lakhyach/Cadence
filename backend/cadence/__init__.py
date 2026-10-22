"""Cadence Health — consolidated clinical API.

This package is the single, real, database-backed FastAPI service that the
Cadence frontend talks to. It preserves the domain model of the original
microservices (users, patient/provider profiles, consultations, medical
images, audit logs) while giving the application a coherent, testable
boundary. The original per-service folders remain in the repo for reference.
"""
