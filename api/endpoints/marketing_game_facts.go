package endpoints

import (
	"encoding/json"

	"api.clyde.games/models"
	"gorm.io/gorm"
)

const (
	marketingFactCoverage = "coverage"
	marketingFactHistory  = "history"
	marketingFactImpact   = "impact"
)

type storedCreatorFacts struct {
	Coverage string `json:"coverage"`
	Reply    string `json:"reply"`
}

func targetGameFactQuery(db *gorm.DB, project, kind string) *gorm.DB {
	return db.Where("project = ? AND kind = ?", project, kind)
}

func readTargetGameFact(db *gorm.DB, project, kind string, id uint) (models.MarketingTargetGameFact, error) {
	var row models.MarketingTargetGameFact
	err := targetGameFactQuery(db, project, kind).Where("target_id = ?", id).Take(&row).Error
	return row, err
}

// Call under the shared target's row lock; versions are checked by the caller.
func saveTargetGameFact(db *gorm.DB, project, kind string, id, version uint, value string, creating bool) error {
	if creating {
		return db.Create(&models.MarketingTargetGameFact{Project: project, TargetID: id, Kind: kind, Version: version, Data: value}).Error
	}
	return targetGameFactQuery(db.Model(&models.MarketingTargetGameFact{}), project, kind).Where("target_id = ?", id).
		Updates(map[string]any{"version": version, "data": value}).Error
}

func loadCreatorFacts(db *gorm.DB, project string, target uint) (models.MarketingCreatorEvidence, error) {
	var old models.MarketingCreatorEvidence
	if project == marketingProject {
		err := db.First(&old, target).Error
		return old, err
	}
	fact, err := readTargetGameFact(db, project, marketingFactCoverage, target)
	if err != nil {
		return old, err
	}
	var v storedCreatorFacts
	if err := json.Unmarshal([]byte(fact.Data), &v); err != nil {
		return old, err
	}
	return models.MarketingCreatorEvidence{TargetID: fact.TargetID, Version: fact.Version, Coverage: v.Coverage, Reply: v.Reply}, nil
}

func persistCreatorFacts(db *gorm.DB, project string, row *models.MarketingCreatorEvidence, creating bool) error {
	if project == marketingProject {
		if creating {
			return db.Create(row).Error
		}
		return db.Save(row).Error
	}
	encoded, err := json.Marshal(storedCreatorFacts{Coverage: row.Coverage, Reply: row.Reply})
	if err != nil {
		return err
	}
	return saveTargetGameFact(db, project, marketingFactCoverage, row.TargetID, row.Version, string(encoded), creating)
}

func loadHistoryFacts(db *gorm.DB, project string, ids []uint) ([]models.MarketingTargetHistory, error) {
	var rows []models.MarketingTargetHistory
	if project == marketingProject {
		err := db.Where("target_id IN ?", ids).Find(&rows).Error
		return rows, err
	}
	var facts []models.MarketingTargetGameFact
	if err := targetGameFactQuery(db, project, marketingFactHistory).Where("target_id IN ?", ids).Find(&facts).Error; err != nil {
		return nil, err
	}
	for _, f := range facts {
		rows = append(rows, models.MarketingTargetHistory{TargetID: f.TargetID, Version: f.Version, History: f.Data})
	}
	return rows, nil
}

func loadImpactFacts(db *gorm.DB, project string, ids []uint) ([]models.MarketingTargetImpact, error) {
	var rows []models.MarketingTargetImpact
	if project == marketingProject {
		err := db.Where("target_id IN ?", ids).Find(&rows).Error
		return rows, err
	}
	var facts []models.MarketingTargetGameFact
	if err := targetGameFactQuery(db, project, marketingFactImpact).Where("target_id IN ?", ids).Find(&facts).Error; err != nil {
		return nil, err
	}
	for _, f := range facts {
		rows = append(rows, models.MarketingTargetImpact{TargetID: f.TargetID, Version: f.Version, Observations: f.Data})
	}
	return rows, nil
}
