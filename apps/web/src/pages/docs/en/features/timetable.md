---
title: Timetable
section: Features
order: 2
---

# Timetable

The main page has **Course List**, **My Timetable**, and **Optimizer** views. The timetable grid shows Monday to Friday from 07:30 to 20:00. Your selections are saved in this browser.

## Build a schedule

1. In **Course List**, expand a course to see details, prerequisites, and available teaching slots.
2. Select a lecture, exercise, or seminar slot. If the course needs more than one unit type, select one of each.
3. To change a time, select another slot of the same type. The app replaces your previous selection.
4. Open **My Timetable** to review the week. The bar above shows the number of courses, credits, and any conflicts.

Click a timetable block to see its time, room, lecturer, and course details, or to pick another slot. The cross removes the course. You can **undo** removing, clearing, or replacing a timetable right after.

## Conflicts and incomplete courses

| Status              | Meaning                                                                |
| ------------------- | ---------------------------------------------------------------------- |
| **Conflict**        | Selected slots overlap in time.                                        |
| **Campus conflict** | Less than 40 minutes separate classes at different known VŠE campuses. |
| **Incomplete**      | A required unit type, such as an exercise, has not been selected.      |
| **Selected**        | No detected issue.                                                     |

The app recognizes Žižkov rooms starting `RB`, `NB`, `IB`, or `SB` (plus Vencovského aula and Likešova aula), and Jižní Město rooms starting `JM`. It cannot warn about a campus transfer when a room's campus is unknown. Check the final timetable in InSIS before enrolling.

## Drag-to-filter

In **My Timetable**, drag across an empty part of the grid and confirm **Search courses**. The app switches to **Course List** and shows courses with a slot in that day and time range. Remove the window above the list or under **Time restriction**.

## Saved schedules

Save up to five named schedules from **My Timetable**. You can switch between them, duplicate one to try a variation, or delete one. Schedules are stored in this browser.

## Start over

Use **Clear timetable** in the page header (in the menu on a phone) to remove every selected course. If a saved schedule is open, it is emptied as well. You can undo this right after. **Change plan** returns to setup after a confirmation and clears your timetable, study plan choices, and completed-course marks. Saved schedules stay.

## Share and export

- **Share timetable** creates a short link to a read-only snapshot. Anyone with the link can view it and save a copy among their own schedules. Treat the link as access to the snapshot.
- **Export to calendar** suggests the dates of the planned semester; adjust them to your faculty's schedule. Then download an `.ics` file or copy a link your calendar app can subscribe to.
- **Image export** saves a picture of the timetable.

## Refresh course data

Expand a course and use its refresh icon to request current information from InSIS. The course updates in place when the request finishes. A per-course cooldown limits repeated refreshes; the UI shows the remaining time.

## Prerequisites

When InSIS provides prerequisite data, the expanded course row groups it as required, incompatible after completion, incompatible in the same semester, or recommended. When one of several required courses is enough, the heading says so. Click a linked course code to search for it. Filtering based on completed courses also uses applicable prerequisite information.

## Student ratings

The **Studolog** column and the expanded course row show a course's rating and difficulty from [Studolog](https://studolog.cz) when students have rated it there. Students write the ratings on Studolog; Kreditožrouti only displays them. We refresh the ratings about once a week. Click the column header to sort by rating; unrated courses always come last. You can also [filter](/docs/en/features/filters#choose-by-rating) by rating and difficulty.

## Mark as completed

Use **Mark as completed** in an expanded course row, or mark several courses in step 4 of the setup wizard. Completed courses are left out of the list. Turn on **Include completed** to find and unmark one.
