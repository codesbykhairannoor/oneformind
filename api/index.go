package handler

import (
	"fmt"
	"net/http"

	_ "github.com/jackc/pgx/v5/stdlib"

	"tranvas-api/backend/calendar"
	"tranvas-api/backend/financeassets"
	"tranvas-api/backend/financebudgets"
	"tranvas-api/backend/financecategories"
	"tranvas-api/backend/financesavings"
	"tranvas-api/backend/financetransactions"
	"tranvas-api/backend/financeyearly"
	"tranvas-api/backend/goals"
	"tranvas-api/backend/goalsmilestones"
	"tranvas-api/backend/habits"
	"tranvas-api/backend/jobs"
	"tranvas-api/backend/journals"
	"tranvas-api/backend/mcptokens"
	"tranvas-api/backend/paymentduitkucallback"
	"tranvas-api/backend/paymentduitkucheckout"
	"tranvas-api/backend/paymentpaypalcapture"
	"tranvas-api/backend/paymentpaypalcheckout"
	"tranvas-api/backend/paymentupgrade"
	"tranvas-api/backend/plannerdaily"
	"tranvas-api/backend/plannertasks"
	"tranvas-api/backend/relations"
	"tranvas-api/backend/shareddb"
	"tranvas-api/backend/studyarchives"
	"tranvas-api/backend/studycourses"
	"tranvas-api/backend/user"
)

func Handler(w http.ResponseWriter, r *http.Request) {
	route := r.URL.Query().Get("route")

	// SECURITY CRITICAL: Always strip any client-supplied identity headers/params
	shareddb.StripClientIdentityHeaders(r)

	// Only verified signed payment webhooks may bypass Bearer authentication.
	if route != "payment-duitku-callback" {
		db := shareddb.Get()
		_, status, errMsg := shareddb.AuthenticateBearerRequest(db, r, route)
		if errMsg != "" {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(status)
			_, _ = w.Write([]byte(fmt.Sprintf(`{"error": %q}`, errMsg)))
			return
		}
	}

	switch route {
	case "calendar":
		calendar.CalendarHandler(w, r)
	case "finance-assets":
		financeassets.FinanceAssetsHandler(w, r)
	case "finance-budgets":
		financebudgets.FinanceBudgetsHandler(w, r)
	case "finance-categories":
		financecategories.FinanceCategoriesHandler(w, r)
	case "finance-savings":
		financesavings.FinanceSavingsHandler(w, r)
	case "finance-transactions":
		financetransactions.FinanceTransactionsHandler(w, r)
	case "finance-yearly":
		financeyearly.FinanceYearlyHandler(w, r)
	case "goals-milestones":
		goalsmilestones.GoalsMilestonesHandler(w, r)
	case "goals":
		goals.GoalsHandler(w, r)
	case "habits":
		habits.HabitsHandler(w, r)
	case "jobs":
		jobs.JobsHandler(w, r)
	case "journals":
		journals.JournalsHandler(w, r)
	case "mcp-tokens":
		mcptokens.McpTokensHandler(w, r)
	case "mcp-whoami":
		mcptokens.McpWhoamiHandler(w, r)
	case "payment-duitku-callback":
		paymentduitkucallback.PaymentDuitkuCallbackHandler(w, r)
	case "payment-duitku-checkout":
		paymentduitkucheckout.PaymentDuitkuCheckoutHandler(w, r)
	case "payment-paypal-capture":
		paymentpaypalcapture.PaymentPaypalCaptureHandler(w, r)
	case "payment-paypal-checkout":
		paymentpaypalcheckout.PaymentPaypalCheckoutHandler(w, r)
	case "payment-upgrade":
		paymentupgrade.PaymentUpgradeHandler(w, r)
	case "planner-daily":
		plannerdaily.PlannerDailyHandler(w, r)
	case "planner-tasks":
		plannertasks.PlannerTasksHandler(w, r)
	case "relations":
		relations.RelationsHandler(w, r)
	case "study-archives":
		studyarchives.StudyArchivesHandler(w, r)
	case "study-courses":
		studycourses.StudyCoursesHandler(w, r)
	case "user":
		user.UserHandler(w, r)
	default:
		http.Error(w, `{"error": "Route not found"}`, http.StatusNotFound)
	}
}
