# Parking app specification (generated)

## Reservations
- Drivers reserve a spot through the app ahead of arrival.
- A reservation holds the spot for 15 minutes past the booked start time, then it is released.
- Each driver may hold one active reservation at a time.

## Payment
- Parking is billed per started 30-minute block at 2 EUR per block.
- Overstaying a booked period costs double the normal rate.
- Payment is taken by card only; cash is not accepted.

## Charging and operations
- Charging spots are shown on the floor map.
- Non-electric cars parked in charging spots are fined 50 EUR.
- The operator can close a floor for maintenance.
- Reservations on a closed floor are moved to another floor automatically.
